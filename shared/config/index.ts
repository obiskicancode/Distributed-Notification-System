import breaker_filter from "../utils/breaker_filter.js"
import "./load-env.js"

const is_dev = process.env.NODE_ENV === "development"
const is_prod = process.env.NODE_ENV === "production"

/**
 * Process-wide runtime configuration derived from environment variables.
 */
export const config = {
  is_dev,
  is_prod,
  SERVICE_DISCOVERY_USE_LOCALHOST:
    process.env.SERVICE_DISCOVERY_USE_LOCALHOST === "true",

  TEMPLATE_SERVICE: "template-service",
  GATEWAY_SERVICE: "gateway-service",
  EMAIL_SERVICE: "email-service",
  PUSH_SERVICE: "push-service",

  TEMPLATE_SERVICE_PORT: +process.env.TEMPLATE_SERVICE_PORT!,
  GATEWAY_SERVICE_PORT: +process.env.GATEWAY_SERVICE_PORT!,
  EMAIL_SERVICE_PORT: +process.env.EMAIL_SERVICE_PORT!,
  PUSH_SERVICE_PORT: +process.env.PUSH_SERVICE_PORT!,
  HOST: "0.0.0.0",

  TEMPLATE_SERVICE_DB: process.env.TEMPLATE_SERVICE_DB,

  REDIS_HOST: process.env.REDIS_HOST!,
  REDIS_PORT: +process.env.REDIS_PORT!,

  CONSUL_HOST: process.env.CONSUL_HOST!,
  CONSUL_PORT: +process.env.CONSUL_PORT!,

  INTERNAL_SERVICE_SECRET: process.env.INTERNAL_SERVICE_SECRET!,

  RABBITMQ_CONNECTION_URL: process.env.RABBITMQ_CONNECTION_URL!,
  NOTIFICATION_EXCHANGE: "notifications.direct",
  NOTIFICATION_RETRY_DELAY: 20000,
  NOTIFICATION_MAX_RETRIES: 3,
  EMAIL_ROUTING_KEY: "email",
  PUSH_ROUTING_KEY: "push",

  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS?.split(",") || [],

  BREAKER_OPTIONS: is_dev
    ? {
        timeout: 30000,
        resetTimeout: 1000,
        errorThresholdPercentage: 50,
        volumeThreshold: 1,
        errorFilter: breaker_filter,
      }
    : {
        timeout: 3000,
        resetTimeout: 30000,
        errorThresholdPercentage: 20,
        volumeThreshold: 10,
        errorFilter: breaker_filter,
      },
}
