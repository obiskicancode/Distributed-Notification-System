import { readFileSync } from "node:fs"
import breaker_filter from "../http/breaker-filter.js"
import { public_key } from "../http/credential-proof.js"
import "./load-env.js"

function load_operator_public_key(env: NodeJS.ProcessEnv) {
  const path = env.OPERATOR_PUBLIC_KEY_FILE?.trim()
  if (!path) return env.OPERATOR_PUBLIC_KEY

  const pem = readFileSync(path, "utf8").trim()
  public_key(pem, "ed25519")
  return pem
}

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
    MIGRATE_ON_STARTUP: env.MIGRATE_ON_STARTUP !== "false",

    REDIS_URL: env.REDIS_URL,
    CONSUL_HOST: env.CONSUL_HOST!,
    CONSUL_PORT: Number(env.CONSUL_PORT ?? 8500),

    OPERATOR_PUBLIC_KEY: load_operator_public_key(env),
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
