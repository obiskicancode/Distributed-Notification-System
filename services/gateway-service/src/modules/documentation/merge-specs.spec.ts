import { merge_gateway_specs } from "./merge-specs"
import type { OpenAPIObject } from "@nestjs/swagger"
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
