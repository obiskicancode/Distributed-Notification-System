import { generateKeyPairSync, randomUUID } from "node:crypto"
import {
  activation_context,
  activation_message,
  decrypt_key,
  encrypt_key,
  operator_message,
  public_key,
  sign_proof,
  verify_proof,
} from "./credential-proof"
const pair = (type: "ed25519" | "x25519") => {
  const keys =
    type === "ed25519"
      ? generateKeyPairSync("ed25519")
      : generateKeyPairSync("x25519")
  return {
    publicKey: keys.publicKey
      .export({ type: "spki", format: "pem" })
      .toString(),
    privateKey: keys.privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString(),
  }
}
it("binds operator proofs to the exact operation, body, nonce and time", () => {
  const key = pair("ed25519"),
    nonce = randomUUID()
  const message = operator_message(
    "POST",
    "/api/v1/applications",
    "1234567890",
    nonce,
    { name: "Orders", rate_limit: 100 },
  )
  const signature = sign_proof(message, key.privateKey)
  expect(verify_proof(message, signature, key.publicKey)).toBe(true)
  expect(
    verify_proof(
      operator_message("POST", "/api/v1/applications", "1234567890", nonce, {
        rate_limit: 100,
        name: "Orders",
      }),
      signature,
      key.publicKey,
    ),
  ).toBe(true)
  expect(
    verify_proof(
      operator_message("POST", "/api/v1/applications", "1234567890", nonce, {
        name: "Changed",
        rate_limit: 100,
      }),
      signature,
      key.publicKey,
    ),
  ).toBe(false)
  expect(
    verify_proof(
      operator_message(
        "DELETE",
        "/api/v1/applications",
        "1234567890",
        nonce,
        {},
      ),
      signature,
      key.publicKey,
    ),
  ).toBe(false)
  expect(verify_proof(message, signature, pair("ed25519").publicKey)).toBe(
    false,
  )
  expect(() => public_key(key.privateKey, "ed25519")).toThrow()
  expect(() => public_key(pair("x25519").publicKey, "ed25519")).toThrow()
})
it("requires the activation signing key and protects issued credentials even if the proof is replayed first", () => {
  const signing = pair("ed25519"),
    encryption = pair("x25519"),
    attacker = pair("x25519")
  const app = randomUUID(),
    grant = randomUUID(),
    context = activation_context(app, grant)
  const message = activation_message(app, grant, "token", "challenge")
  expect(
    verify_proof(
      message,
      sign_proof(message, signing.privateKey),
      signing.publicKey,
    ),
  ).toBe(true)
  expect(
    verify_proof(
      activation_message(randomUUID(), grant, "token", "challenge"),
      sign_proof(message, signing.privateKey),
      signing.publicKey,
    ),
  ).toBe(false)
  const value = { api_key: "plaintext-must-not-leak" },
    envelope = encrypt_key(value, encryption.publicKey, context)
  expect(JSON.stringify(envelope)).not.toContain(value.api_key)
  expect(decrypt_key(envelope, encryption.privateKey, context)).toEqual(value)
  expect(() => decrypt_key(envelope, attacker.privateKey, context)).toThrow()
  expect(() =>
    decrypt_key(
      envelope,
      encryption.privateKey,
      activation_context(randomUUID(), grant),
    ),
  ).toThrow()
  expect(() =>
    decrypt_key(
      { ...envelope, tag: "a".repeat(22) },
      encryption.privateKey,
      context,
    ),
  ).toThrow()
})
