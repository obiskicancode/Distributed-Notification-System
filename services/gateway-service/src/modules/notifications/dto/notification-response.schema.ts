import type { SchemaObject } from "@nestjs/swagger/dist/interfaces/open-api-spec.interface"
/**
 * OpenAPI schema for notification acceptance and status responses.
 */
export const notification_status_response: SchemaObject = {
  type: "object",
  required: ["success", "data"],
  properties: {
    success: { type: "boolean" },
    message: { type: "string" },
    data: {
      type: "object",
      required: [
        "notification_id",
        "application_id",
        "request_id",
        "notification_type",
        "status",
      ],
      properties: {
        notification_id: { type: "string", format: "uuid" },
        application_id: { type: "string", format: "uuid" },
        request_id: { type: "string" },
        notification_type: { type: "string", enum: ["email", "push"] },
        status: {
          type: "string",
          enum: ["queued", "processing", "sent", "partially_sent", "failed"],
        },
        template_code: { type: "string" },
        template_version: { type: "integer" },
        attempts: { type: "integer" },
        accepted: {
          type: "integer",
          description: "Destinations accepted by the delivery provider",
        },
        created_at: { type: "string", format: "date-time" },
        updated_at: { type: "string", format: "date-time" },
        error: { type: "string", nullable: true },
      },
    },
  },
}
