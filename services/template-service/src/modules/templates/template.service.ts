import AppError from "@dns/runtime/http/app-error"
import type { Template } from "./template.entity.js"
import { create_template, find_template_by_id } from "./template.repository.js"
/**
 * Creates a new immutable version from an existing template.
 *
 * Accepted notifications retain the template snapshot they were queued with.
 */
export async function update_template(
  application_id: string,
  id: string,
  fields: Partial<Template>,
) {
  if (!fields || !Object.keys(fields).length)
    throw new AppError({
      message: "No template fields supplied",
      status_code: 400,
    })
  const existing = await find_template_by_id(application_id, id)
  if (!existing)
    throw new AppError({ message: "Template not found", status_code: 404 })
  return create_template(application_id, { ...existing, ...fields })
}
