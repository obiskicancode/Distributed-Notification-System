import { isAxiosError } from "axios"

import * as STATUS_CODES from "../constants/status-codes.js"

/**
 * Determines whether an error should count toward opening a circuit breaker.
 *
 * Client errors (4xx) indicate a problem with the request rather than the
 * upstream service, so they are filtered out and do not trip the breaker.
 *
 * @param err - Error thrown by the guarded operation.
 * @returns `true` when the error should be counted against the breaker.
 */
const breaker_filter = (err: unknown) => {
  if (isAxiosError(err)) {
    const status: number =
      err.response?.status ||
      err?.status ||
      err.response?.data?.status_code ||
      STATUS_CODES.INTERNAL_SERVER_ERROR

    if (
      status >= STATUS_CODES.BAD_REQUEST &&
      status < STATUS_CODES.INTERNAL_SERVER_ERROR
    ) {
      return true
    }
  }

  return false
}

export default breaker_filter
