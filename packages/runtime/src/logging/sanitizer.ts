/**
 * Field-name fragments that must never appear in logs or API responses.
 */
export const sensitive_fields = [
  "password",
  "token",
  "signature",
  "authorization",
  "cookie",
  "access_token",
  "refresh_token",
  "api_key",
  "secret",
  "apikey",
  "x-user-id",
  "x-api-key",
  "auth",
  "private_key",
  "ciphertext",
  "recipient",
  "variables",
  "configuration",
]

/**
 * Recursively replaces values whose keys contain a sensitive field fragment
 * with a redaction marker.
 *
 * @param obj - Object to sanitize.
 * @returns A sanitized copy, or `null` when the input is not an object.
 */
export function sanitize_object(
  obj: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!obj || typeof obj !== "object") return null

  const sanitized: Record<string, unknown> = {}

  for (const [key, value] of Object.entries(obj)) {
    const lower_key = key.toLowerCase()

    const is_sensitive = sensitive_fields.some(field =>
      lower_key.includes(field),
    )

    if (is_sensitive) {
      sanitized[key] = "***REDACTED***"
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      sanitized[key] = sanitize_object(value as Record<string, unknown>)
    } else if (Array.isArray(value)) {
      sanitized[key] = value.map((item: unknown) => {
        if (typeof item === "object" && item !== null) {
          return sanitize_object(item as Record<string, unknown>)
        }
        return item
      })
    } else {
      sanitized[key] = value
    }
  }

  return sanitized
}
