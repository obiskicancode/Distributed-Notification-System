import CircuitBreaker from "opossum"

import { config } from "../config/index.js"
import logger from "../logging/logger.js"

/**
 * Logs every state transition of a circuit breaker.
 *
 * @param breaker - Circuit breaker whose lifecycle events should be observed.
 * @param service - Service name used in log messages.
 */
export const breaker_listeners = <T>(
  breaker: CircuitBreaker<[], T>,
  service: string,
) => {
  breaker.on("open", () => {
    logger.error(`Circuit OPEN - ${service} appears to be down`)
  })

  breaker.on("halfOpen", () => {
    logger.error(`Circuit HALF-OPEN - Testing ${service}`)
  })

  breaker.on("close", () => {
    logger.info(`Circuit CLOSED - ${service} restored`)
  })
}

/**
 * Creates a circuit breaker for an upstream operation and attaches state
 * transition logging.
 *
 * @param operation - Work to execute while the circuit is closed.
 * @param service - Service name used for logging and breaker identification.
 * @returns A configured circuit breaker instance.
 */
const circuit_breaker = <T>(operation: () => Promise<T>, service: string) => {
  const breaker = new CircuitBreaker(operation, config.BREAKER_OPTIONS)

  breaker_listeners<T>(breaker, service)

  return breaker
}

export default circuit_breaker
