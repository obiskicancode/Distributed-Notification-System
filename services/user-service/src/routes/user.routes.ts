import { is_internal_request } from "@dns/shared/utils/internal-auth"
import { FastifyInstance, FastifyRequest } from "fastify"

import * as ERROR_CODES from "@dns/shared/constants/error-codes"
import * as STATUS_CODES from "@dns/shared/constants/status-codes"
import * as SYSTEM_MESSAGES from "@dns/shared/constants/system-message"
import AppError from "@dns/shared/utils/AppError"

import { UserModel } from "../models/user.model.js"
import {
  push_token_schema,
  update_preferences_schema,
  update_user_schema,
  user_schema,
} from "../schemas/user.schema.js"

const user_id = (request: FastifyRequest) => {
  return request.headers["x-user-id"] as string
}

const user_route = (fastify: FastifyInstance) => {
  const user_model = new UserModel()

  fastify.addHook("preHandler", (request, _reply, done) => {
    if (!is_internal_request(request.headers["x-internal-secret"]))
      throw new AppError({
        message: "Unauthorized service request",
        status_code: 401,
      })
    const id = request.headers["x-user-id"]
    if (!id)
      throw new AppError({
        message: SYSTEM_MESSAGES.MISSING_USERID_HEADER,
        status_code: STATUS_CODES.BAD_REQUEST,
        code: ERROR_CODES.VALIDATION_ERROR,
      })

    done()
  })

  fastify.get(
    "/",
    {
      schema: user_schema,
    },
    async (request, reply) => {
      const id = user_id(request)

      const user = await user_model.find_by_id(id)

      if (!user)
        throw new AppError({
          message: SYSTEM_MESSAGES.USER_NOT_FOUND,
          status_code: STATUS_CODES.NOT_FOUND,
          code: ERROR_CODES.USER_NOT_FOUND,
        })

      reply.code(STATUS_CODES.OK).send({
        message: SYSTEM_MESSAGES.USER_RETRIEVED,
        success: true,
        data: { ...user },
      })
    },
  )

  fastify.patch<{ Body: UpdateUser }>(
    "/",
    {
      schema: update_user_schema,
    },
    async (request, reply) => {
      const id = user_id(request)

      await user_model.update_user(request.body, id)

      reply.code(STATUS_CODES.OK).send({
        success: true,
        message: SYSTEM_MESSAGES.USER_UPDATED,
        data: request.body,
      })
    },
  )

  fastify.post<{ Body: UpdatePreferences }>(
    "/preferences",
    {
      schema: update_preferences_schema,
    },
    async (request, reply) => {
      const id = user_id(request)

      await user_model.update_preferences(request.body, id)

      reply.code(STATUS_CODES.OK).send({
        success: true,
        message: SYSTEM_MESSAGES.NOTIFICATION_PREFERENCE_UPDATED,
        data: { ...request.body },
      })
    },
  )

  fastify.post<{ Body: PushToken }>(
    "/push-tokens",
    {
      schema: push_token_schema,
    },
    async (request, reply) => {
      const id = user_id(request)

      const message = await user_model.push_tokens(request.body.token, id)

      reply.code(STATUS_CODES.OK).send({
        success: true,
        message,
      })
    },
  )
}

export default user_route
