import { create_config } from "./index"

it("parses shared ports, flags, origins and credentials from one snapshot", () => {
  const env = {
    NODE_ENV: "production",
    GATEWAY_SERVICE_PORT: "4100",
    WEBHOOK_SERVICE_PORT: "4105",
    SERVICE_DISCOVERY_USE_LOCALHOST: "true",
    WEBHOOK_ALLOW_PRIVATE: "false",
    ALLOWED_ORIGINS: " https://a.example, ,https://b.example ",
    NOTIFICATION_SERVICE_DB: "postgresql://database/notifications",
    TEMPLATE_SERVICE_DB: "postgresql://database/templates",
    MIGRATE_ON_STARTUP: "false",
    REDIS_PASSWORD: "redis-test-password",
    OPERATOR_PUBLIC_KEY: "operator-public-key",
    APPLICATION_ENCRYPTION_KEY: "encryption-key",
  }
  const config = create_config(env)
  expect(config.is_prod).toBe(true)
  expect(config.is_dev).toBe(false)
  expect(config.GATEWAY_SERVICE_PORT).toBe(4100)
  expect(config.WEBHOOK_SERVICE_PORT).toBe(4105)
  expect(config.SERVICE_DISCOVERY_USE_LOCALHOST).toBe(true)
  expect(config.WEBHOOK_ALLOW_PRIVATE).toBe(false)
  expect(config.ALLOWED_ORIGINS).toEqual([
    "https://a.example",
    "https://b.example",
  ])
  expect(config.NOTIFICATION_SERVICE_DB).toBe(env.NOTIFICATION_SERVICE_DB)
  expect(config.TEMPLATE_SERVICE_DB).toBe(env.TEMPLATE_SERVICE_DB)
  expect(config.MIGRATE_ON_STARTUP).toBe(false)
  expect(config.REDIS_PASSWORD).toBe(env.REDIS_PASSWORD)
  expect(config.OPERATOR_PUBLIC_KEY).toBe(env.OPERATOR_PUBLIC_KEY)
  expect(config.APPLICATION_ENCRYPTION_KEY).toBe(env.APPLICATION_ENCRYPTION_KEY)
  env.OPERATOR_PUBLIC_KEY = "changed-after-startup"
  expect(config.OPERATOR_PUBLIC_KEY).toBe("operator-public-key")
})

it("provides service defaults without empty origins or implicit private webhooks", () => {
  const config = create_config({})
  expect(config.GATEWAY_SERVICE_PORT).toBe(3003)
  expect(config.TEMPLATE_SERVICE_PORT).toBe(3004)
  expect(config.EMAIL_SERVICE_PORT).toBe(3005)
  expect(config.PUSH_SERVICE_PORT).toBe(3006)
  expect(config.WEBHOOK_SERVICE_PORT).toBe(3007)
  expect(config.REDIS_PORT).toBe(6379)
  expect(config.REDIS_PASSWORD).toBeUndefined()
  expect(config.MIGRATE_ON_STARTUP).toBe(true)
  expect(config.CONSUL_PORT).toBe(8500)
  expect(config.ALLOWED_ORIGINS).toEqual([])
  expect(config.WEBHOOK_ALLOW_PRIVATE).toBe(false)
})
