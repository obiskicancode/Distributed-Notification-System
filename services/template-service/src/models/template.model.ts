import AppError from "@dns/shared/utils/AppError"
import { TemplateDataSource } from "../config/datasource.js"
import { Template, TemplateType } from "../entities/template-entity.js"
const repository = TemplateDataSource.getRepository(Template)
const not_found = () =>
  new AppError({ message: "Template not found", status_code: 404 })
/**
 * Lists all templates for an application, newest versions first.
 */
export const find_all_templates = (application_id: string) =>
  repository.find({
    where: { application_id },
    order: { name: "ASC", version: "DESC" },
  })
/**
 * Creates the next immutable version of a template.
 *
 * @throws {AppError} When a concurrent update wins the version race.
 */
export async function create_template(
  application_id: string,
  body: Partial<Template>,
) {
  const type = body.type ?? TemplateType.EMAIL
  return TemplateDataSource.transaction(async manager => {
    const repo = manager.getRepository(Template)
    const latest = await repo.findOne({
      where: { application_id, name: body.name, type },
      order: { version: "DESC" },
      lock: { mode: "pessimistic_write" },
    })
    try {
      return await repo.save(
        repo.create({
          application_id,
          name: body.name,
          subject: body.subject,
          body: body.body,
          type,
          image_url: body.image_url,
          action_url: body.action_url,
          metadata: body.metadata,
          version: (latest?.version ?? 0) + 1,
        }),
      )
    } catch (error) {
      if ((error as { code?: string }).code === "ER_DUP_ENTRY")
        throw new AppError({
          message: "Concurrent template update; retry",
          status_code: 409,
        })
      throw error
    }
  })
}
/**
 * Finds a template by name and channel, optionally pinning a version.
 *
 * @throws {AppError} When no matching template exists.
 */
export async function find_template(
  application_id: string,
  template_code: string,
  type: TemplateType,
  version?: number,
) {
  const template = await repository.findOne({
    where: {
      application_id,
      name: template_code,
      type,
      ...(version === undefined ? {} : { version }),
    },
    order: { version: "DESC" },
  })
  if (!template) throw not_found()
  return template
}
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
  const existing = await repository.findOne({ where: { id, application_id } })
  if (!existing) throw not_found()
  return create_template(application_id, { ...existing, ...fields })
}
/**
 * Deletes a template scoped to its owning application.
 *
 * @throws {AppError} When the template does not exist.
 */
export async function delete_template(application_id: string, id: string) {
  const result = await repository.delete({ id, application_id })
  if (!result.affected) throw not_found()
}
