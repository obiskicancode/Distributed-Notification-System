import { StoreError } from "../../common/errors/store-error"

/**
 * Validates pagination bounds shared by list endpoints.
 */
export function pagination(limit: number, offset: number) {
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  )
    throw new StoreError(400, "Invalid pagination")
}
