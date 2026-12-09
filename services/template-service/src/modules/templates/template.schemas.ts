import base_response from "@dns/runtime/http/schemas/base-response"
import error_response_schema from "@dns/runtime/http/schemas/error-response-schema"

const shared_template_properties = {
  id: { type: "string", format: "uuid" },
  application_id: { type: "string", format: "uuid" },
  name: { type: "string", minLength: 1, maxLength: 150 },
  type: { type: "string", enum: ["EMAIL", "PUSH"] },
  subject: { type: "string" },
  body: { type: "string" },
  image_url: { type: ["string", "null"] },
  action_url: { type: ["string", "null"] },
  metadata: { type: ["object", "null"], additionalProperties: true },
  version: { type: "integer", minimum: 1 },
  created_at: { type: "string", format: "date-time" },
  updated_at: { type: "string", format: "date-time" },
}

/**
 * Response schema for listing all application templates.
 */
export const templates_schema = {
  description: "Get all templates",
  tags: ["Templates"],
  response: {
    200: {
      type: "object",
      properties: {
        ...base_response,
        data: {
          type: "object",
          properties: {
            templates: {
              type: "array",
              items: {
                type: "object",
                properties: shared_template_properties,
              },
            },
            meta: {
              type: "object",
              properties: {
                total: { type: "number" },
              },
            },
          },
        },
      },
    },
    500: error_response_schema,
  },
}

/**
 * Response schema for fetching the latest template by name and channel.
 */
export const template_schema = {
  description: "Get the latest application template by name and channel",
  querystring: {
    type: "object",
    properties: {
      type: { type: "string", enum: ["EMAIL", "PUSH"], default: "EMAIL" },
    },
  },
  tags: ["Templates"],
  params: {
    type: "object",
    required: ["template_code"],
    properties: { template_code: { type: "string" } },
  },
  response: {
    200: {
      type: "object",
      properties: {
        ...base_response,
        data: {
          type: "object",
          properties: shared_template_properties,
        },
      },
    },
    404: error_response_schema,
    500: error_response_schema,
  },
}

/**
 * Response schema for fetching a specific template version.
 */
export const versioned_template_schema = {
  ...template_schema,
  description: "Get a template by name and version",
  params: {
    type: "object",
    required: ["template_code", "version"],
    properties: {
      template_code: { type: "string" },
      version: { type: "integer", minimum: 1 },
    },
  },
}

/**
 * Request and response schema for creating a template.
 */
export const create_template_schema = {
  description: "Create a new template",
  tags: ["Templates"],
  body: {
    type: "object",
    required: ["name", "subject", "body", "type"],
    additionalProperties: false,
    properties: {
      name: { type: "string", minLength: 1, maxLength: 150 },
      type: { type: "string", enum: ["EMAIL", "PUSH"] },
      subject: { type: "string" },
      body: { type: "string" },
      image_url: { type: "string" },
      action_url: { type: "string" },
      metadata: { type: "object", additionalProperties: { type: "string" } },
    },
  },
  response: {
    201: {
      type: "object",
      properties: {
        ...base_response,
        data: {
          type: "object",
          properties: shared_template_properties,
        },
      },
    },
    500: error_response_schema,
  },
}

/**
 * Request and response schema for creating a new template version.
 */
export const update_template_schema = {
  description: "Create a new immutable version from a template",
  tags: ["Templates"],
  params: {
    type: "object",
    required: ["template_id"],
    properties: { template_id: { type: "string", format: "uuid" } },
  },
  body: {
    type: "object",
    properties: {
      name: { type: "string", minLength: 1, maxLength: 150 },
      subject: { type: "string" },
      body: { type: "string" },
      image_url: { type: "string" },
      action_url: { type: "string" },
      metadata: { type: "object", additionalProperties: { type: "string" } },
      type: { type: "string", enum: ["EMAIL", "PUSH"] },
    },
    additionalProperties: false,
  },
  response: {
    200: {
      type: "object",
      properties: {
        ...base_response,
        data: {
          type: "object",
          properties: shared_template_properties,
        },
      },
    },
    404: error_response_schema,
    500: error_response_schema,
  },
}

/**
 * Request and response schema for deleting a template.
 */
export const delete_template_schema = {
  description: "Delete template",
  tags: ["Templates"],
  params: {
    type: "object",
    required: ["template_id"],
    properties: { template_id: { type: "string", format: "uuid" } },
  },
  response: {
    200: {
      type: "object",
      properties: base_response,
    },
    404: error_response_schema,
  },
}
