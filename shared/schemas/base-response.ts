/**
 * Reusable OpenAPI fields present in every successful response envelope.
 */
const base_response = {
  success: { type: "boolean" },
  message: { type: "string" },
  status_code: { type: "number" },
}

export default base_response
