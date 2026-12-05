import { timingSafeEqual } from "node:crypto"
import { config } from "../config/index.js"

/**
 * Ensures the shared internal service secret is configured.
 *
 * @throws When `INTERNAL_SERVICE_SECRET` is missing or empty.
 */
export function require_internal_secret(): void {
  if (!config.INTERNAL_SERVICE_SECRET?.trim()) {
    throw new Error("INTERNAL_SERVICE_SECRET must be configured")
  }
}

/**
 * Verifies an incoming internal-service credential using a constant-time
 * comparison.
 *
 * @param header - Value of the `x-internal-secret` header.
 * @returns `true` when the header matches the configured secret.
 */
export function is_internal_request(header: unknown): boolean {
  const secret = config.INTERNAL_SERVICE_SECRET
  if (!secret?.trim() || typeof header !== "string") return false
  const actual = Buffer.from(header)
  const expected = Buffer.from(secret)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
