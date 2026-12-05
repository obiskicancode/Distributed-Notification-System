import { createHmac } from "node:crypto"
import { lookup } from "node:dns/promises"
import http from "node:http"
import https from "node:https"
import { BlockList, isIP } from "node:net"
import type { WebhookConfiguration, WebhookEvent } from "./contracts.js"

const blocked = new BlockList()
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as [string, number][])
  blocked.addSubnet(address, prefix, "ipv4")

for (const [address, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["::ffff:0:0", 96],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["2001:db8::", 32],
] as [string, number][])
  blocked.addSubnet(address, prefix, "ipv6")

/**
 * Reports whether private webhook destinations are allowed.
 *
 * This is only possible outside production and must be explicitly enabled with
 * `WEBHOOK_ALLOW_PRIVATE=true`.
 */
export function private_webhooks_allowed() {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.WEBHOOK_ALLOW_PRIVATE === "true"
  )
}

/**
 * Validates a webhook URL and resolves it to a single allowed address.
 *
 * HTTPS is required in production, and loopback, private, link-local, and
 * other reserved ranges are rejected unless private webhooks are enabled.
 *
 * @param raw - Candidate webhook URL.
 * @returns The parsed URL and the first resolved address.
 * @throws When the URL is malformed or resolves to a blocked address.
 */
export async function webhook_target(raw: string) {
  const url = new URL(raw)
  const allow_private = private_webhooks_allowed()
  if (
    (url.protocol !== "https:" &&
      !(allow_private && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.hash
  )
    throw new Error(
      "Webhook URL must use HTTPS without credentials or fragments",
    )
  const host = url.hostname.replace(/^\[|\]$/g, "")
  const addresses = isIP(host)
    ? [{ address: host, family: isIP(host) }]
    : await lookup(host, { all: true })
  if (
    !addresses.length ||
    (!allow_private &&
      addresses.some(item =>
        blocked.check(item.address, item.family === 6 ? "ipv6" : "ipv4"),
      ))
  )
    throw new Error("Webhook URL must resolve only to public addresses")
  return { url, address: addresses[0] }
}

/**
 * Computes the HMAC signature sent with a webhook delivery.
 *
 * @param secret - Webhook signing secret.
 * @param timestamp - Unix timestamp included in the signed payload.
 * @param body - Serialized event body.
 * @returns Hexadecimal HMAC-SHA256 digest.
 */
export function webhook_signature(
  secret: string,
  timestamp: string,
  body: string,
) {
  return createHmac("sha256", secret)
    .update(`${timestamp}.${body}`)
    .digest("hex")
}

/**
 * Posts a signed event to an application's webhook endpoint.
 *
 * The validated address is pinned for the request to prevent DNS rebinding.
 *
 * @param configuration - Destination URL and signing secret.
 * @param event - Event payload to deliver.
 * @throws When the request fails or the endpoint does not return 2xx.
 */
export async function send_webhook(
  configuration: WebhookConfiguration,
  event: WebhookEvent,
): Promise<void> {
  const { url, address } = await webhook_target(configuration.url)
  const body = JSON.stringify(event),
    timestamp = String(Math.floor(Date.now() / 1000))
  await new Promise<void>((resolve, reject) => {
    const request = (url.protocol === "https:" ? https : http).request(
      url,
      {
        method: "POST",
        family: address.family,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          "X-Notification-Event-ID": event.id,
          "X-Notification-Timestamp": timestamp,
          "X-Notification-Signature": `v1=${webhook_signature(configuration.secret, timestamp, body)}`,
        },
        lookup: (_host, _options, callback) =>
          callback(null, address.address, address.family),
        timeout: 10000,
      },
      response => {
        response.resume()
        if (
          response.statusCode &&
          response.statusCode >= 200 &&
          response.statusCode < 300
        )
          resolve()
        else reject(new Error(`Webhook returned HTTP ${response.statusCode}`))
      },
    )
    request.on("timeout", () => request.destroy(new Error("Webhook timed out")))
    request.on("error", reject)
    request.end(body)
  })
}
