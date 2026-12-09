import { config } from "@dns/runtime/config"
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto"

/**
 * Derives the 32-byte AES key used to encrypt application configuration.
 *
 * @throws When `APPLICATION_ENCRYPTION_KEY` decodes to fewer than 32 bytes.
 */
export function encryption_key(): Buffer {
  const key = Buffer.from(config.APPLICATION_ENCRYPTION_KEY ?? "", "base64")
  if (key.length < 32)
    throw new Error(
      "APPLICATION_ENCRYPTION_KEY must decode from base64 to at least 32 bytes",
    )
  return key.length === 32 ? key : createHash("sha256").update(key).digest()
}

/**
 * Encrypts a value with AES-256-GCM bound to an application ID.
 *
 * @param value - Value to encrypt.
 * @param application_id - Associated data that must match during decryption.
 * @returns An `iv.tag.ciphertext` base64 string.
 */
export function seal(value: unknown, application_id: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", encryption_key(), iv)
  cipher.setAAD(Buffer.from(application_id))
  const body = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ])
  return [iv, cipher.getAuthTag(), body]
    .map(part => part.toString("base64"))
    .join(".")
}

/**
 * Decrypts a value produced by {@link seal}.
 *
 * @param value - `iv.tag.ciphertext` base64 string.
 * @param application_id - Associated data used during encryption.
 * @returns The decrypted value.
 * @throws When the ciphertext or associated data is invalid.
 */
export function unseal<T>(value: string, application_id: string): T {
  const [iv, tag, body] = value
    .split(".")
    .map(part => Buffer.from(part, "base64"))
  const cipher = createDecipheriv("aes-256-gcm", encryption_key(), iv)
  cipher.setAAD(Buffer.from(application_id))
  cipher.setAuthTag(tag)
  return JSON.parse(
    Buffer.concat([cipher.update(body), cipher.final()]).toString("utf8"),
  ) as T
}

/**
 * Hashes an API key or webhook secret with SHA-256.
 *
 * @param secret - Plaintext secret.
 * @returns Lowercase hexadecimal digest.
 */
export function hash_secret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex")
}

/**
 * Compares a plaintext secret against a stored hash in constant time.
 *
 * @param secret - Plaintext secret to check.
 * @param hash - Expected SHA-256 hex digest.
 * @returns `true` when the secret matches the hash.
 */
export function matches_secret(secret: string, hash: string): boolean {
  const expected = Buffer.from(hash, "hex"),
    actual = Buffer.from(hash_secret(secret), "hex")
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

/**
 * Produces a stable hash of a notification payload for idempotency checks.
 *
 * Object keys are sorted recursively so semantically identical payloads hash
 * identically.
 *
 * @param value - Payload to fingerprint.
 * @returns SHA-256 hex digest of the canonical JSON representation.
 */
export function payload_hash(value: unknown): string {
  const canonical = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(canonical)
    if (item && typeof item === "object")
      return Object.fromEntries(
        Object.entries(item)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, child]) => [key, canonical(child)]),
      )
    return item
  }
  return hash_secret(JSON.stringify(canonical(value)))
}
