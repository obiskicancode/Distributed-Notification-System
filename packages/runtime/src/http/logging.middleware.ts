import { FastifyReply, FastifyRequest } from "fastify"
import logger from "../logging/logger.js"
import { sanitize_object } from "../logging/sanitizer.js"

/**
 * Fastify hook that logs sanitized request and response details.
 *
 * Sensitive headers and body fields are redacted before they reach the logs.
 *
 * @param request - Incoming Fastify request.
 * @param reply - Outgoing Fastify reply.
 */
// eslint-disable-next-line @typescript-eslint/require-await
export async function logging_middleware(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const start_time = Date.now()
  const { method, url } = request

  const sanitized_headers = sanitize_object(
    request.headers as Record<string, unknown>,
  )

  const sanitized_body = sanitize_object(
    request.body as Record<string, unknown>,
  )

  logger.info({
    type: "REQUEST",
    method,
    url,
    headers: sanitized_headers,
    body: sanitized_body,
    timestamp: new Date().toISOString(),
  })

  reply.raw.on("finish", () => {
    const duration = Date.now() - start_time
    const status_code = reply.statusCode

    logger.info({
      type: "RESPONSE",
      method,
      url,
      status_code,
      duration: `${duration}ms`,
      timestamp: new Date().toISOString(),
    })
  })
}
