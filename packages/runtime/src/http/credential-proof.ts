import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  sign,
  verify,
  type KeyObject,
} from "node:crypto"

/** Accepts only public PEM keys of the expected algorithm. */
export function public_key(pem: string, type: "ed25519" | "x25519"): KeyObject {
  if (
    typeof pem !== "string" ||
    pem.length > 2048 ||
    !pem.startsWith("-----BEGIN PUBLIC KEY-----") ||
    pem.includes("PRIVATE KEY")
  )
    throw new Error("A public PEM key is required")
  const key = createPublicKey(pem)
  if (key.asymmetricKeyType !== type)
    throw new Error(`Expected ${type} public key`)
  return key
}
export const key_fingerprint = (pem: string) =>
  createHash("sha256")
    .update(createPublicKey(pem).export({ type: "spki", format: "der" }))
    .digest("hex")

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonical(v)]),
    )
  return value
}
/** Domain separation binds operator proof to method, exact target, body, time and nonce. */
export const operator_message = (
  method: string,
  target: string,
  timestamp: string,
  nonce: string,
  body?: unknown,
) =>
  Buffer.from(
    JSON.stringify([
      "dns-operator-v1",
      method.toUpperCase(),
      target,
      timestamp,
      nonce,
      canonical(body ?? null),
    ]),
  )
export const activation_message = (
  application_id: string,
  activation_id: string,
  token: string,
  challenge: string,
) =>
  Buffer.from(
    JSON.stringify([
      "dns-activation-v1",
      application_id,
      activation_id,
      token,
      challenge,
    ]),
  )
export const sign_proof = (message: Uint8Array, private_key: string) =>
  sign(null, message, private_key).toString("base64url")
export function verify_proof(
  message: Uint8Array,
  signature: unknown,
  pem: string,
): boolean {
  try {
    if (typeof signature !== "string" || !/^[A-Za-z0-9_-]{86}$/.test(signature))
      return false
    const bytes = Buffer.from(signature, "base64url")
    return (
      bytes.toString("base64url") === signature &&
      verify(null, message, public_key(pem, "ed25519"), bytes)
    )
  } catch {
    return false
  }
}

export interface KeyEnvelope {
  algorithm: "X25519-HKDF-SHA256-A256GCM"
  ephemeral_public_key: string
  salt: string
  iv: string
  ciphertext: string
  tag: string
}
export const activation_context = (
  application_id: string,
  activation_id: string,
) => `dns-activation-key-v1:${application_id}:${activation_id}`

/** Encrypts issued credentials to the registered client, including during a redemption race. */
export function encrypt_key(
  value: unknown,
  pem: string,
  context: string,
): KeyEnvelope {
  const peer = public_key(pem, "x25519")
  const ephemeral = generateKeyPairSync("x25519")
  const salt = randomBytes(32),
    iv = randomBytes(12)
  const shared = diffieHellman({
    privateKey: ephemeral.privateKey,
    publicKey: peer,
  })
  const key = Buffer.from(hkdfSync("sha256", shared, salt, context, 32))
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  cipher.setAAD(Buffer.from(context))
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ])
  return {
    algorithm: "X25519-HKDF-SHA256-A256GCM",
    ephemeral_public_key: ephemeral.publicKey
      .export({ type: "spki", format: "pem" })
      .toString(),
    salt: salt.toString("base64url"),
    iv: iv.toString("base64url"),
    ciphertext: ciphertext.toString("base64url"),
    tag: cipher.getAuthTag().toString("base64url"),
  }
}
export function decrypt_key<T>(
  envelope: KeyEnvelope,
  private_key: string | KeyObject,
  context: string,
): T {
  if (envelope.algorithm !== "X25519-HKDF-SHA256-A256GCM")
    throw new Error("Unsupported key envelope")
  const shared = diffieHellman({
    privateKey:
      typeof private_key === "string"
        ? // createPrivateKey is imported below to keep the accepted type explicit.
          createPrivateKey(private_key)
        : private_key,
    publicKey: public_key(envelope.ephemeral_public_key, "x25519"),
  })
  const key = Buffer.from(
    hkdfSync(
      "sha256",
      shared,
      Buffer.from(envelope.salt, "base64url"),
      context,
      32,
    ),
  )
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(envelope.iv, "base64url"),
  )
  decipher.setAAD(Buffer.from(context))
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64url"))
  return JSON.parse(
    Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, "base64url")),
      decipher.final(),
    ]).toString("utf8"),
  ) as T
}
