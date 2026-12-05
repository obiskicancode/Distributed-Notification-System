import type { FastifyDynamicSwaggerOptions } from "@fastify/swagger"
import error_response_schema from "../schemas/error-response-schema.js"

export const service_security_schemes = {
  "internal-service": {
    type: "apiKey" as const,
    in: "header" as const,
    name: "x-internal-secret",
    description:
      "Shared service credential. Clients use a bearer token at the gateway instead.",
  },
}

// This transform affects documentation only, preserving runtime route validation.
export const document_service_security: NonNullable<
  FastifyDynamicSwaggerOptions["transform"]
> = ({ schema, url, route }) => {
  const internal = /^\/api\/v1\/(users|templates)(\/|$)/.test(url)
  const user = /^\/api\/v1\/users(\/|$)/.test(url)
  const templateItem = /^\/api\/v1\/templates\/:[^/]+$/.test(url)
  const templateName = route.method === "GET" || route.method === "HEAD"
  return {
    // OpenAPI requires identical parameter names at the same path level.
    // GET uses a template name; PATCH and DELETE use a UUID at this same URL.
    url: templateItem ? "/api/v1/templates/:template_identifier" : url,
    schema: {
      ...schema,
      ...(templateItem && {
        params: {
          type: "object",
          required: ["template_identifier"],
          properties: {
            template_identifier: {
              type: "string",
              description: templateName
                ? "Template name (template_code)"
                : "Template ID (UUID)",
            },
          },
        },
      }),
      security: internal ? [{ "internal-service": [] }] : [],
      ...(user && {
        headers: {
          type: "object",
          required: ["x-user-id"],
          properties: {
            "x-user-id": {
              type: "string",
              description: "User ID supplied by the gateway",
            },
          },
        },
      }),
      response: {
        ...(schema.response as Record<string, unknown> | undefined),
        ...(internal && { 401: error_response_schema }),
      },
    },
  }
}
