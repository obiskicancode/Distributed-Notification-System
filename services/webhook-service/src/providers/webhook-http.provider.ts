import type { WebhookConfiguration, WebhookEvent } from "@dns/contracts"
import { webhook_signature, webhook_target } from "@dns/runtime/http/webhook"
import http from "node:http"
import https from "node:https"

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
