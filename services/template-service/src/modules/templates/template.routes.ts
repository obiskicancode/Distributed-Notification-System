import { update_template } from "./template.service.js"
import { is_internal_request } from "@dns/runtime/http/internal-auth"
import AppError from "@dns/runtime/http/app-error"
import * as statusCodes from "@dns/runtime/http/constants/status-codes"
import * as sysMsg from "@dns/runtime/http/constants/system-message"
import { type FastifyInstance, type FastifyRequest } from "fastify"

import { Template, TemplateType } from "./template.entity.js"
import {
  create_template,
  delete_template,
  find_all_templates,
  find_template,
} from "./template.repository.js"
import {
  create_template_schema,
  delete_template_schema,
  template_schema,
  templates_schema,
  update_template_schema,
  versioned_template_schema,
} from "./template.schemas.js"

/**
 * Extracts the authenticated application ID supplied by the gateway.
 */
const application_id = (request: FastifyRequest) =>
  request.headers["x-application-id"] as string

/**
 * Selects the template channel from the query string, defaulting to email.
 */
const template_type = (request: FastifyRequest) =>
  (request.query as { type?: string }).type === "PUSH"
    ? TemplateType.PUSH
    : TemplateType.EMAIL

/**
 * Registers the internal template CRUD routes.
 *
 * Every route requires the internal service secret and an application ID.
 */
const template_routes = (fastify: FastifyInstance) => {
  fastify.addHook("preHandler", (request, _reply, done) => {
    if (!is_internal_request(request.headers["x-internal-secret"]))
      throw new AppError({
        message: "Unauthorized service request",
        status_code: 401,
      })
    if (
      typeof request.headers["x-application-id"] !== "string" ||
      !/^[0-9a-f-]{36}$/.test(request.headers["x-application-id"])
    )
      throw new AppError({
        message: "Application identity is required",
        status_code: 400,
      })
    done()
  })
  fastify.get(
    "/",
    {
      schema: templates_schema,
    },
    async (request, reply) => {
      const templates = await find_all_templates(application_id(request))

      reply.code(statusCodes.OK).send({
        success: true,
        message: sysMsg.TEMPLATE_LIST_RETRIEVED,
        status_code: statusCodes.OK,
        data: { templates, meta: { total: templates.length } },
      })
    },
  )

  fastify.post<{
    Body: Partial<Template>
  }>(
    "/",
    {
      schema: create_template_schema,
    },
    async (request, reply) => {
      const template = await create_template(
        application_id(request),
        request.body,
      )

      reply.code(statusCodes.CREATED).send({
        success: true,
        status_code: statusCodes.CREATED,
        message: sysMsg.TEMPLATE_CREATED,
        data: template,
      })
    },
  )

  fastify.get<{ Params: { template_code: string } }>(
    "/:template_code",
    {
      schema: template_schema,
    },
    async (request, reply) => {
      const template = await find_template(
        application_id(request),
        request.params.template_code,
        template_type(request),
      )
      reply.code(statusCodes.OK).send({
        success: true,
        status_code: statusCodes.OK,
        message: sysMsg.TEMPLATE_RETRIEVED,
        data: template,
      })
    },
  )

  fastify.get<{ Params: { template_code: string; version: number } }>(
    "/:template_code/:version",
    {
      schema: versioned_template_schema,
    },
    async (request, reply) => {
      const template = await find_template(
        application_id(request),
        request.params.template_code,
        template_type(request),
        +request.params.version,
      )
      reply.code(statusCodes.OK).send({
        success: true,
        status_code: statusCodes.OK,
        message: sysMsg.TEMPLATE_RETRIEVED,
        data: template,
      })
    },
  )

  fastify.patch<{
    Body: Partial<Template>
    Params: { template_id: string }
  }>(
    "/:template_id",
    {
      schema: update_template_schema,
    },
    async (request, reply) => {
      const { template_id } = request.params
      const fields = request.body

      const result = await update_template(
        application_id(request),
        template_id,
        fields,
      )

      reply.send({
        success: true,
        status_code: statusCodes.OK,
        message: sysMsg.TEMPLATE_UPDATED,
        data: result,
      })
    },
  )

  fastify.delete<{ Params: { template_id: string } }>(
    "/:template_id",
    {
      schema: delete_template_schema,
    },
    async (request, reply) => {
      await delete_template(application_id(request), request.params.template_id)

      reply.code(statusCodes.OK).send({
        success: true,
        status_code: statusCodes.OK,
        message: sysMsg.TEMPLATE_DELETED,
      })
    },
  )
}

export default template_routes
