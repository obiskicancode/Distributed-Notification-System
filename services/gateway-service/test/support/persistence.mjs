import { createRequire } from "node:module"
const require = createRequire(import.meta.url)
import "reflect-metadata"
const { Database } = require("../../src/infrastructure/database/database.ts")
const {
  ApplicationsRepository,
} = require("../../src/modules/applications/applications.repository.ts")
const {
  ApiKeysRepository,
} = require("../../src/modules/api-keys/api-keys.repository.ts")
const {
  ApplicationsService,
} = require("../../src/modules/applications/applications.service.ts")
const {
  ProviderConfigurationsRepository,
} = require("../../src/modules/provider-configurations/provider-configurations.repository.ts")
const {
  OutboxRepository,
} = require("../../src/modules/outbox/outbox.repository.ts")
const {
  WebhooksRepository,
} = require("../../src/modules/webhooks/webhooks.repository.ts")
const {
  NotificationsRepository,
} = require("../../src/modules/notifications/notifications.repository.ts")
export function create_test_store() {
  const database = new Database(),
    applications = new ApplicationsRepository(database),
    keys = new ApiKeysRepository(database),
    outbox = new OutboxRepository(database),
    configurations = new ProviderConfigurationsRepository(database),
    webhooks = new WebhooksRepository(database, outbox),
    notifications = new NotificationsRepository(database, outbox, webhooks),
    service = new ApplicationsService(database, applications, keys)
  const context = {
    get pool() {
      return database.pool
    },
  }
  for (const owner of [
    database,
    applications,
    keys,
    outbox,
    configurations,
    webhooks,
    notifications,
    service,
  ])
    for (const name of Object.getOwnPropertyNames(
      Object.getPrototypeOf(owner),
    )) {
      if (
        name !== "constructor" &&
        typeof Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(owner),
          name,
        )?.value === "function"
      )
        context[name] = owner[name].bind(owner)
    }
  return context
}
