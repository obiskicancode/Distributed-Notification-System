import { config as runtime_config } from "@dns/runtime/config"
import { randomBytes, randomUUID } from "node:crypto"
import { seal, unseal, matches_secret, hash_secret } from "./crypto"
it("encrypts configurations with tenant-bound authenticated encryption", () => {
  runtime_config.APPLICATION_ENCRYPTION_KEY = randomBytes(32).toString("base64")
  const a = randomUUID(),
    b = randomUUID(),
    config = { password: "smtp-secret" }
  const encrypted = seal(config, a)
  expect(encrypted).not.toContain("smtp-secret")
  expect(unseal(encrypted, a)).toEqual(config)
  expect(() => unseal(encrypted, b)).toThrow()
  expect(matches_secret("correct", hash_secret("correct"))).toBe(true)
  expect(matches_secret("incorrect", hash_secret("correct"))).toBe(false)
})
it("derives a valid AES-256 key from longer configured key material", () => {
  runtime_config.APPLICATION_ENCRYPTION_KEY = randomBytes(64).toString("base64")
  const app = randomUUID(),
    value = { password: "long-key-secret" }
  expect(unseal(seal(value, app), app)).toEqual(value)
})
