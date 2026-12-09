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
    PROVISIONING_TOKEN: "operator-token",
    APPLICATION_ENCRYPTION_KEY: "encryption-key",
  }
  const config = create_config(env)
  expect(config.is_prod).toBe(true)
  expect(config.is_dev).toBe(false)
  expect(config.GATEWAY_SERVICE_PORT).toBe(4100)
  expect(config.NOTIFICATION_API_URL).toBe("http://localhost:4100")
  expect(config.WEBHOOK_SERVICE_PORT).toBe(4105)
  expect(config.SERVICE_DISCOVERY_USE_LOCALHOST).toBe(true)
  expect(config.WEBHOOK_ALLOW_PRIVATE).toBe(false)
  expect(config.ALLOWED_ORIGINS).toEqual([
    "https://a.example",
    "https://b.example",
  ])
  expect(config.NOTIFICATION_SERVICE_DB).toBe(env.NOTIFICATION_SERVICE_DB)
  expect(config.TEMPLATE_SERVICE_DB).toBe(env.TEMPLATE_SERVICE_DB)
  expect(config.PROVISIONING_TOKEN).toBe(env.PROVISIONING_TOKEN)
  expect(config.APPLICATION_ENCRYPTION_KEY).toBe(env.APPLICATION_ENCRYPTION_KEY)
  env.PROVISIONING_TOKEN = "changed-after-startup"
  expect(config.PROVISIONING_TOKEN).toBe("operator-token")
})

it("provides service defaults without empty origins or implicit private webhooks", () => {
  const config = create_config({})
  expect(config.GATEWAY_SERVICE_PORT).toBe(3003)
  expect(config.TEMPLATE_SERVICE_PORT).toBe(3004)
  expect(config.EMAIL_SERVICE_PORT).toBe(3005)
  expect(config.PUSH_SERVICE_PORT).toBe(3006)
  expect(config.WEBHOOK_SERVICE_PORT).toBe(3007)
  expect(config.REDIS_PORT).toBe(6379)
  expect(config.CONSUL_PORT).toBe(8500)
  expect(config.ALLOWED_ORIGINS).toEqual([])
  expect(config.WEBHOOK_ALLOW_PRIVATE).toBe(false)
  expect(config.NOTIFICATION_API_URL).toBe("http://localhost:3003")
})
