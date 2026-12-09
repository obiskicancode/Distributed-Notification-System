import { config } from "../config/index.js"
import type { FastifyReply, FastifyRequest } from "fastify"
import * as STATUS_CODES from "./constants/status-codes.js"
import * as SYSTEM_MESSAGES from "./constants/system-message.js"
import type { IError } from "@dns/contracts"
import logger from "../logging/logger.js"

/**
 * Shape of the JSON body returned for every handled error.
 */
interface ErrorResponse {
  success: false
  status_code: number
  message: string
  error_code?: string
  details?: any
  timestamp: string
  path: string
  request_id?: string
  stack?: string
}

/**
 * Fastify error handler that logs failures and sends a consistent error body.
 *
 * Operational errors expose their own message and details; unexpected errors
 * return a generic message and only include a stack trace outside production.
 *
 * @param error - Error or thrown value received by Fastify.
 * @param request - Request that triggered the error.
 * @param reply - Reply used to send the error response.
 */
const errorHandler = (
  error: any,
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const err = error as IError
  const statusCode =
    err.status_code ??
    (typeof error.statusCode === "number"
      ? error.statusCode
      : STATUS_CODES.INTERNAL_SERVER_ERROR)
  const isOperational =
    err.is_operational ?? (statusCode >= 400 && statusCode < 500)
  const isDevelopment = !config.is_prod

  const errorContext = {
    message: err.message,
    statusCode,
    isOperational,
    path: request.url,
    method: request.method,
    requestId: request.id,
    userId: (request as any).user?.id,
    stack: err.stack,
  }

  if (statusCode >= 500) {
    logger.error(errorContext, "Server Error")
  } else if (statusCode >= 400) {
    logger.warn(errorContext, "Client Error")
  } else {
    logger.info(errorContext, "Error")
  }

  const message = isOperational
    ? err.message
    : SYSTEM_MESSAGES.INTERNAL_SERVER_ERROR

  const errorResponse: ErrorResponse = {
    success: false,
    status_code: statusCode,
    message,
    timestamp: new Date().toISOString(),
    path: request.url,
    request_id: request.id,
  }

  if (err.code) {
    errorResponse.error_code = err.code
  }

  if (err.validation) {
    errorResponse.details = err.validation
  } else if (isOperational && err.details) {
    errorResponse.details = err.details
  }

  if (isDevelopment && !isOperational && err.stack) {
    errorResponse.stack = err.stack
  }

  reply.status(statusCode).send(errorResponse)
}

export default errorHandler
