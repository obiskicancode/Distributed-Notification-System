import { randomBytes, randomUUID } from "node:crypto"
import {
  seal,
  unseal,
  matches_secret,
  hash_secret,
} from "@dns/shared/application/crypto"
import { sanitize_object } from "@dns/shared/utils/sanitizer"
import { merge_gateway_specs } from "../../swagger/merge-specs"
import type { OpenAPIObject } from "@nestjs/swagger"
it("encrypts configurations with tenant-bound authenticated encryption", () => {
  process.env.APPLICATION_ENCRYPTION_KEY = randomBytes(32).toString("base64")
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
it("redacts application keys, credentials and destinations from logs", () => {
  expect(
    sanitize_object({
      "X-API-Key": "secret",
      recipient: { email: "private@example.com" },
      configuration: { private_key: "private" },
      variables: { email: "private" },
    }),
  ).toEqual({
    "X-API-Key": "***REDACTED***",
    recipient: "***REDACTED***",
    configuration: "***REDACTED***",
    variables: "***REDACTED***",
  })
})
it("merges only application template routes with gateway authentication", () => {
  const base: OpenAPIObject = {
    openapi: "3.0.3",
    info: { title: "Gateway", version: "2" },
    paths: {
      "/health": { get: { responses: { "200": { description: "gateway" } } } },
    },
  }
  const document: OpenAPIObject = {
    openapi: "3.0.3",
    info: { title: "Templates", version: "1" },
    paths: {
      "/api/v1/templates/": {
        get: {
          security: [{ "internal-service": [] }],
          parameters: [
            {
              in: "header",
              name: "x-application-id",
              schema: { type: "string" },
            },
          ],
          responses: { "200": { description: "templates" } },
        },
      },
      "/health": { get: { responses: { "200": { description: "worker" } } } },
      "/api/v1/auth/login": {
        post: { responses: { "200": { description: "obsolete" } } },
      },
    },
  }
  const merged = merge_gateway_specs(base, [
    { name: "template-service", document },
  ])
  expect(merged.paths["/api/v1/templates/"]?.get?.security).toEqual([
    { "application-key": [] },
  ])
  expect(merged.paths["/api/v1/templates/"]?.get?.parameters).toEqual([])
  expect(merged.paths["/api/v1/auth/login"]).toBeUndefined()
  expect(merged.paths["/health"]?.get?.responses["200"]).toEqual({
    description: "gateway",
  })
})

it("derives a valid AES-256 key from longer configured key material", () => {
  process.env.APPLICATION_ENCRYPTION_KEY = randomBytes(64).toString("base64")
  const app = randomUUID(),
    value = { password: "long-key-secret" }
  expect(unseal(seal(value, app), app)).toEqual(value)
})
