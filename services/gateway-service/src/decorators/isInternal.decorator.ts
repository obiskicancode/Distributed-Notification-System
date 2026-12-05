import { SetMetadata } from "@nestjs/common"

export const IS_INTERNAL_KEY = "isInternal"

/**
 * Marks a route as reachable by authenticated internal services.
 */
export const AllowInternal = () => SetMetadata(IS_INTERNAL_KEY, true)

export const INTERNAL_ONLY_KEY = "internalOnly"

/**
 * Restricts a route to requests carrying the internal service secret.
 */
export const InternalOnly = () => SetMetadata(INTERNAL_ONLY_KEY, true)
