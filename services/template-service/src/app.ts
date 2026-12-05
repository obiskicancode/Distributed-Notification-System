import swagger from "@fastify/swagger"
import {
  document_service_security,
  service_security_schemes,
} from "@dns/shared/utils/swagger"
import swaggerUi from "@fastify/swagger-ui"
import Fastify from "fastify"

import * as STATUS_CODES from "@dns/shared/constants/status-codes"
import * as SYSTEM_MESSAGES from "@dns/shared/constants/system-message"
import { logging_middleware } from "@dns/shared/middleware/logging.middleware"
import health_schema from "@dns/shared/schemas/health-schema"
import error_handler from "@dns/shared/utils/error_handler"

import template_routes from "./routes/template_route.js"
/**
 * Fastify application for the template service.
 */
const app = Fastify({ logger: false })

app.addHook("preHandler", logging_middleware)

await app.register(swagger, {
  transform: document_service_security,
  openapi: {
    components: { securitySchemes: service_security_schemes },
    info: {
      title: "Template Service",
      version: "1.0.0",
    },
  },
})

await app.register(swaggerUi, {
  routePrefix: "/docs",
  uiConfig: {
    docExpansion: "full",
    deepLinking: false,
  },
  staticCSP: true,
})

app.register(template_routes, { prefix: "/api/v1/templates" })

app.get(
  "/health",
  {
    schema: health_schema,
  },
  async (_request, reply) => {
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
