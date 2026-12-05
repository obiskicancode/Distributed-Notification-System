import type { FastifyDynamicSwaggerOptions } from "@fastify/swagger"
import error_response_schema from "../schemas/error-response-schema.js"

/**
 * OpenAPI security schemes shared by the internal services.
 */
export const service_security_schemes = {
  "internal-service": {
    type: "apiKey" as const,
    in: "header" as const,
    name: "x-internal-secret",
    description:
      "Shared service credential. Applications use X-API-Key at the gateway instead.",
  },
}

/**
 * Swagger transform that documents internal service authentication and
 * normalizes colliding template path parameters.
 *
 * The transform affects documentation only and does not change runtime route
 * validation. OpenAPI requires identical parameter names at the same path
 * level, so GET (template name) and PATCH/DELETE (UUID) share
 * `:template_identifier`.
 */
export const document_service_security: NonNullable<
  FastifyDynamicSwaggerOptions["transform"]
> = ({ schema, url, route }) => {
  const internal = /^\/api\/v1\/(templates)(\/|$)/.test(url)
  const user = internal
  const templateItem = /^\/api\/v1\/templates\/:[^/]+$/.test(url)
  const templateName = route.method === "GET" || route.method === "HEAD"
  return {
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
          required: ["x-application-id"],
          properties: {
            "x-application-id": {
              type: "string",
              description: "Application ID supplied by the gateway",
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
