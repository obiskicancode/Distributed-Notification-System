import type { SchemaObject } from "@nestjs/swagger/dist/interfaces/open-api-spec.interface"

const record: SchemaObject = {
  type: "object",
  required: [
    "request_id",
    "user_id",
    "notification_type",
    "status",
    "timestamp",
  ],
  properties: {
    request_id: { type: "string" },
    user_id: { type: "string", format: "uuid" },
    notification_type: { type: "string", enum: ["email", "push"] },
    status: { type: "string", enum: ["pending", "delivered", "failed"] },
    priority: { type: "integer", minimum: 0, maximum: 10 },
    timestamp: { type: "string", format: "date-time" },
    error: { type: "string", nullable: true },
  },
}

function envelope(data: SchemaObject): SchemaObject {
  return {
    type: "object",
    required: ["success", "message", "data"],
    properties: {
      success: { type: "boolean" },
      message: { type: "string" },
      data,
    },
  }
}

export const notification_status_response = envelope(record)
export const notification_send_response = envelope({
  oneOf: [
    {
      type: "object",
      required: ["request_id", "notification_type"],
      properties: {
        request_id: { type: "string" },
        notification_type: { type: "string", enum: ["email", "push"] },
        priority: { type: "integer", minimum: 0, maximum: 10 },
      },
      additionalProperties: false,
    },
    record,
  ],
})
export const notification_update_response = envelope({
  type: "object",
  required: ["request_id", "status"],
  properties: {
    request_id: { type: "string" },
    status: { type: "string", enum: ["delivered", "failed"] },
  },
})
