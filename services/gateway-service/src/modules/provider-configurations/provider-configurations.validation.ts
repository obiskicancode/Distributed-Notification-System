import { createPrivateKey, randomBytes } from "node:crypto"
import { webhook_target } from "@dns/runtime/http/webhook"
import type { ConfigurationKind } from "@dns/contracts"

/**
 * Validates a required string field and enforces a maximum length.
 *
 * @param value - Raw field value.
 * @param name - Field name used in the validation error.
 * @param max - Maximum accepted length.
 * @returns The validated string.
 */
function text(value: unknown, name: string, max = 8192): string {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new Error(
      `${name} is required and must be a string of at most ${max} characters`,
    )
  return value
}
/**
 * Validates and normalizes provider or webhook configuration before it is
 * encrypted and stored.
 *
 * Webhook secrets are generated when omitted, and production SMTP
 * configurations must use TLS.
 *
 * @param kind - Configuration type to validate.
 * @param input - Untrusted configuration payload.
 * @returns The normalized configuration.
 * @throws When the configuration is invalid or a webhook target is unsafe.
 */
export async function validate_configuration(
  kind: ConfigurationKind,
  input: unknown,
): Promise<Record<string, unknown>> {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Configuration must be a JSON object")
  const data = input as Record<string, unknown>
  if (kind === "email") {
    const port = Number(data.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw new Error("SMTP port must be between 1 and 65535")
    if (typeof data.secure !== "boolean")
      throw new Error("SMTP secure must be a boolean")
    if (data.require_tls !== undefined && typeof data.require_tls !== "boolean")
      throw new Error("SMTP require_tls must be a boolean")
    if (
      process.env.NODE_ENV === "production" &&
      !data.secure &&
      data.require_tls === false
    )
      throw new Error("Production SMTP must use TLS")
    if (Boolean(data.user) !== Boolean(data.password))
      throw new Error("SMTP user and password must be supplied together")
    const from = text(data.from, "SMTP from", 320)
    if (/[\r\n]/.test(from) || !/[^\s@<>]+@[^\s@<>]+/.test(from))
      throw new Error("Invalid SMTP sender address")
    return {
      host: text(data.host, "SMTP host", 255),
      port,
      secure: data.secure,
      require_tls: data.require_tls ?? !data.secure,
      user: typeof data.user === "string" ? data.user : "",
      password: typeof data.password === "string" ? data.password : "",
      from,
    }
  }
  if (kind === "push") {
    const private_key = text(
      data.private_key,
      "Firebase private_key",
      16384,
    ).replace(/\\n/g, "\n")
    createPrivateKey(private_key)
    return {
      project_id: text(data.project_id, "Firebase project_id", 200),
      client_email: text(data.client_email, "Firebase client_email", 320),
      private_key,
    }
  }
  if (kind === "webhook") {
    const url = text(data.url, "Webhook url", 2048)
    await webhook_target(url)
    const secret =
      data.secret === undefined
        ? randomBytes(32).toString("base64url")
        : text(data.secret, "Webhook secret", 200)
    if (secret.length < 32)
      throw new Error("Webhook secret must contain at least 32 characters")
    return { url, secret }
  }
  throw new Error("Configuration kind must be email, push or webhook")
}
