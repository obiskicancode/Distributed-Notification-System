import { seconds, ThrottlerOptions } from "@nestjs/throttler"

/**
 * Default rate limit for ordinary authenticated routes.
 */
export const DEFAULT_LIMIT: ThrottlerOptions = {
  ttl: seconds(60),
  limit: 100,
}

/**
 * Rate limit for authentication-sensitive routes.
 */
export const AUTH_LIMIT: ThrottlerOptions = {
  ttl: seconds(60),
  limit: 5,
}

/**
 * Rate limit for sensitive management operations.
 */
export const SENSITIVE_LIMIT: ThrottlerOptions = {
  ttl: seconds(60),
  limit: 10,
}

/**
 * Rate limit for public routes.
 */
export const PUBLIC_LIMIT: ThrottlerOptions = {
  ttl: seconds(60),
  limit: 200,
}
