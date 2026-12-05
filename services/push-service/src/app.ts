import * as STATUS_CODES from "@dns/runtime/http/constants/status-codes"
import * as SYSTEM_MESSAGES from "@dns/runtime/http/constants/system-message"
import { logging_middleware } from "@dns/runtime/http/logging.middleware"
import health_schema from "@dns/runtime/http/schemas/health-schema"
import error_handler from "@dns/runtime/http/fastify-error-handler"
import fastifySwagger from "@fastify/swagger"
import fastifySwaggerUi from "@fastify/swagger-ui"
import Fastify, { FastifyReply, FastifyRequest } from "fastify"

/**
 * Fastify application for the push service.
 */
const app = Fastify({ logger: false })

app.addHook("preHandler", logging_middleware)

await app.register(fastifySwagger, {
  openapi: {
    info: {
      title: "Push Service API",
      description: "API documentation for Push Service",
      version: "1.0.0",
    },
    paths: {},
  },
})
await app.register(fastifySwaggerUi, {
  routePrefix: "/docs",
  uiConfig: {
    docExpansion: "list",
    deepLinking: true,
  },
})

app.get(
  "/health",
  {
    schema: health_schema,
  },
  async (_request: FastifyRequest, reply: FastifyReply) => {
    reply.send({
      success: true,
      status_code: STATUS_CODES.OK,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    })
  },
)

app.setNotFoundHandler((_request, reply) => {
  reply.status(STATUS_CODES.NOT_FOUND).send({
    success: false,
    status_code: STATUS_CODES.NOT_FOUND,
    message: SYSTEM_MESSAGES.RESOURCE_NOT_FOUND,
  })
})

app.setErrorHandler(error_handler)

export default app
