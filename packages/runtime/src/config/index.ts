import breaker_filter from "../http/breaker-filter.js"
import "./load-env.js"

/** Builds the shared runtime configuration from an environment snapshot. */
export function create_config(env: NodeJS.ProcessEnv) {
  const gateway_service_port = Number(env.GATEWAY_SERVICE_PORT ?? 3003)
  const is_dev = env.NODE_ENV === "development"
  return {
    NODE_ENV: env.NODE_ENV,
    get is_dev() {
      return this.NODE_ENV === "development"
    },
    get is_prod() {
      return this.NODE_ENV === "production"
    },
    SERVICE_DISCOVERY_USE_LOCALHOST:
      env.SERVICE_DISCOVERY_USE_LOCALHOST === "true",

    TEMPLATE_SERVICE: "template-service",
    GATEWAY_SERVICE: "gateway-service",
    EMAIL_SERVICE: "email-service",
    PUSH_SERVICE: "push-service",
    WEBHOOK_SERVICE: "webhook-service",

    GATEWAY_SERVICE_PORT: gateway_service_port,
    TEMPLATE_SERVICE_PORT: Number(env.TEMPLATE_SERVICE_PORT ?? 3004),
    EMAIL_SERVICE_PORT: Number(env.EMAIL_SERVICE_PORT ?? 3005),
    PUSH_SERVICE_PORT: Number(env.PUSH_SERVICE_PORT ?? 3006),
    WEBHOOK_SERVICE_PORT: Number(env.WEBHOOK_SERVICE_PORT ?? 3007),
    HOST: "0.0.0.0",

    NOTIFICATION_SERVICE_DB: env.NOTIFICATION_SERVICE_DB,
    TEMPLATE_SERVICE_DB: env.TEMPLATE_SERVICE_DB,

    REDIS_HOST: env.REDIS_HOST!,
    REDIS_PORT: Number(env.REDIS_PORT ?? 6379),
    CONSUL_HOST: env.CONSUL_HOST!,
    CONSUL_PORT: Number(env.CONSUL_PORT ?? 8500),

    PROVISIONING_TOKEN: env.PROVISIONING_TOKEN,
    INTERNAL_SERVICE_SECRET: env.INTERNAL_SERVICE_SECRET!,
    APPLICATION_ENCRYPTION_KEY: env.APPLICATION_ENCRYPTION_KEY,
    WEBHOOK_ALLOW_PRIVATE: env.WEBHOOK_ALLOW_PRIVATE === "true",

    RABBITMQ_CONNECTION_URL: env.RABBITMQ_CONNECTION_URL!,
    NOTIFICATION_EXCHANGE: "notifications.direct",
    NOTIFICATION_RETRY_DELAY: 20000,
    NOTIFICATION_MAX_RETRIES: 3,
    EMAIL_ROUTING_KEY: "email",
    PUSH_ROUTING_KEY: "push",

    ALLOWED_ORIGINS: (env.ALLOWED_ORIGINS ?? "")
      .split(",")
      .map(origin => origin.trim())
      .filter(Boolean),

    NOTIFICATION_API_URL:
      env.NOTIFICATION_API_URL ?? `http://localhost:${gateway_service_port}`,
    APPLICATION_MANAGEMENT_KEY: env.APPLICATION_MANAGEMENT_KEY,
    SEED_APPLICATION_ID: env.SEED_APPLICATION_ID,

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
}

/** Process-wide configuration. Environment reads belong only in this module. */
export const config = create_config(process.env)
