import { NotificationsRepository } from "../src/modules/notifications/notifications.repository"
import { ProviderConfigurationsRepository } from "../src/modules/provider-configurations/provider-configurations.repository"
import { WebhooksRepository } from "../src/modules/webhooks/webhooks.repository"
import { ApiKeysRepository } from "../src/modules/api-keys/api-keys.repository"
import { randomUUID } from "node:crypto"
import { ValidationPipe } from "@nestjs/common"
import { APP_GUARD } from "@nestjs/core"
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify"
import { Test } from "@nestjs/testing"
import { config } from "@dns/runtime/config"
import { StoreError } from "../src/common/errors/store-error"
import { NotificationsController } from "../src/modules/notifications/notifications.controller"
import { NotificationsService } from "../src/modules/notifications/notifications.service"
import { NotificationsInternalController } from "../src/modules/notifications/internal.controller"
import { ApplicationGuard } from "../src/common/guards/application.guard"
import { RedisService } from "../src/infrastructure/redis/redis.provider"
import { GlobalFilter } from "../src/common/exceptions/filters/global-filter"
import { SwaggerGateway } from "../src/modules/documentation/documentation.service"
import { fetch_template } from "@dns/runtime/service-clients/templates"
import { RabbitMQProvider } from "../src/infrastructure/messaging/rabbitmq.provider"
import { payload_hash } from "../src/common/security/crypto"

jest.mock("@dns/runtime/service-clients/templates", () => ({
  fetch_template: jest.fn(),
}))
const appA = { id: randomUUID(), name: "App A", rate_limit: 100 },
  appB = { id: randomUUID(), name: "App B", rate_limit: 100 }
const id = randomUUID(),
  delivery_id = randomUUID()
const payload = {
  notification_type: "email",
  from: "Orders <orders@example.com>",
  recipient: { email: "ada@example.com" },
  request_id: "order-123",
  template_code: "confirmation",
  variables: { name: "Ada" },
}
describe("Application API", () => {
  let app: NestFastifyApplication
  const records = new Map<string, any>()
  const store = {
    audit_security: jest.fn(() => Promise.resolve()),
    authenticate: jest.fn((key: unknown) => {
      if (key !== "key-a" && key !== "key-b")
        return Promise.reject(
          new StoreError(401, "Invalid application API key"),
        )
      return Promise.resolve(key === "key-a" ? appA : appB)
    }),
    existing: jest.fn((application_id: string, input: any, hash: string) => {
      const row = records.get(application_id + input.request_id)
      if (row && row.hash !== hash)
        return Promise.reject(
          new StoreError(409, "request_id was already used"),
        )
      return Promise.resolve(row?.data)
    }),
    configuration_id: jest.fn(() => Promise.resolve("config-a")),
    enqueue: jest.fn(
      (application_id: string, input: any, hash: string, template: any) => {
        const data = {
          notification_id: id,
          application_id,
          request_id: input.request_id,
          notification_type: input.notification_type,
          status: "queued",
          template_version: template.version,
        }
        records.set(application_id + input.request_id, { hash, data })
        return Promise.resolve(data)
      },
    ),
    get_notification: jest.fn((_id: string, application_id: string) => {
      const row = records.get(application_id + "order-123")
      return row
        ? Promise.resolve(row.data)
        : Promise.reject(new StoreError(404, "Notification not found"))
    }),
    claim_outbox: jest.fn(() => Promise.resolve([])),
    claim_delivery: jest.fn(() => Promise.resolve({ state: "done" })),
    finish_delivery: jest.fn(() => Promise.resolve({ retry: false })),
  }
  const redis = {
    get: jest.fn(() => Promise.resolve(undefined)),
    set: jest.fn(() => Promise.resolve()),
    client: { eval: jest.fn(() => Promise.resolve(1)) },
  }
  beforeAll(async () => {
    config.INTERNAL_SERVICE_SECRET = "test-worker-secret"
    jest.mocked(fetch_template).mockResolvedValue({
      id: randomUUID(),
      name: "confirmation",
      version: 1,
      subject: "Hello",
      body: "Hello",
    })
    const module = await Test.createTestingModule({
      controllers: [NotificationsController, NotificationsInternalController],
      providers: [
        NotificationsService,
        SwaggerGateway,
        { provide: APP_GUARD, useClass: ApplicationGuard },
        { provide: NotificationsRepository, useValue: store },
        { provide: ProviderConfigurationsRepository, useValue: store },
        { provide: WebhooksRepository, useValue: store },
        { provide: ApiKeysRepository, useValue: store },
        { provide: RedisService, useValue: redis },
        { provide: RabbitMQProvider, useValue: { publish: jest.fn() } },
      ],
    }).compile()
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    )
    app.setGlobalPrefix("api/v1")
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    )
    app.useGlobalFilters(new GlobalFilter())
    app.get(SwaggerGateway).setup(app)
    await app.init()
    await app.getHttpAdapter().getInstance().ready()
  })
  afterAll(async () => {
    await app.close()
  })
  it("requires an application key and rejects legacy bearer/shared-secret access", async () => {
    for (const headers of [
      {},
      { authorization: "Bearer obsolete" },
      { "x-internal-secret": "test-worker-secret" },
    ]) {
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/notifications/send",
        headers,
        payload,
      })
      expect(response.statusCode).toBe(401)
    }
  })
  it("accepts direct destinations, ignores spoofed application headers and pins a template", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/notifications/send",
      headers: { "x-api-key": "key-a", "x-application-id": appB.id },
      payload,
    })
    expect(response.statusCode).toBe(202)
    expect(response.json().data.application_id).toBe(appA.id)
    expect(fetch_template).toHaveBeenCalledWith(
      "confirmation",
      appA.id,
      "email",
      undefined,
    )
    expect(store.enqueue).toHaveBeenCalledTimes(1)
    expect(store.enqueue.mock.lastCall?.[1].from).toBe(payload.from)
  })
  it("returns the same notification for retries and rejects changed payloads", async () => {
    const first = await app.inject({
      method: "POST",
      url: "/api/v1/notifications/send",
      headers: { "x-api-key": "key-a" },
      payload,
    })
    expect(first.statusCode).toBe(202)
    expect(store.enqueue).toHaveBeenCalledTimes(1)
    const changed = await app.inject({
      method: "POST",
      url: "/api/v1/notifications/send",
      headers: { "x-api-key": "key-a" },
      payload: { ...payload, from: "another@example.com" },
    })
    expect(changed.statusCode).toBe(409)
  })
  it("isolates status queries by application", async () => {
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/api/v1/notifications/${id}`,
          headers: { "x-api-key": "key-a" },
        })
      ).statusCode,
    ).toBe(200)
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/api/v1/notifications/${id}`,
          headers: { "x-api-key": "key-b" },
        })
      ).statusCode,
    ).toBe(404)
  })
  it("rejects invalid and cross-channel destinations without accepting jobs", async () => {
    for (const invalid of [
      { ...payload, user_id: randomUUID() },
      { ...payload, recipient: { email: "invalid" } },
      {
        ...payload,
        recipient: { email: "ada@example.com", push_tokens: ["token"] },
      },
      { ...payload, variables: { name: 123 } },
      { ...payload, request_id: "missing-sender", from: undefined },
      { ...payload, from: null },
      { ...payload, from: "invalid" },
      { ...payload, from: "one@example.com, Orders <two@example.com>" },
      {
        ...payload,
        notification_type: "push",
        recipient: { push_tokens: ["token"] },
      },
    ]) {
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/v1/notifications/send",
            headers: { "x-api-key": "key-a" },
            payload: invalid,
          })
        ).statusCode,
      ).toBe(400)
    }
  })
  it("keeps worker endpoints separate from application credentials", async () => {
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/v1/internal/notifications/${id}/claim`,
          headers: { "x-api-key": "key-a" },
          payload: { notification_type: "email", delivery_id },
        })
      ).statusCode,
    ).toBe(401)
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/v1/internal/notifications/${id}/claim`,
          headers: { "x-internal-secret": "test-worker-secret" },
          payload: { notification_type: "email", delivery_id },
        })
      ).statusCode,
    ).toBe(201)
  })
  it("enforces application rate limits across keys", async () => {
    redis.client.eval.mockResolvedValueOnce(101)
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/api/v1/notifications/${id}`,
          headers: { "x-api-key": "key-a" },
        })
      ).statusCode,
    ).toBe(429)
    expect(redis.client.eval).toHaveBeenLastCalledWith(expect.any(String), {
      keys: [
        expect.stringMatching(new RegExp(`^dns:application-rate:${appA.id}:`)),
      ],
      arguments: [],
    })
  })
  /**
   * Exercises the embedded gateway document through Swagger's init script,
   * avoiding network discovery; the merge utility is tested separately.
   */
  it("publishes application-key Swagger schemas without old user/auth or internal APIs", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/docs/swagger-ui-init.js",
    })
    expect(response.statusCode).toBe(200)
    expect(response.body).toContain('"application-key"')
    expect(response.body).toContain('"recipient"')
    expect(response.body).not.toContain('"user_id"')
    expect(response.body).not.toContain("/api/v1/internal")
    expect(response.body).not.toContain("JWT-auth")
  })
})
it("canonical payload hashing ignores object key order", () => {
  expect(payload_hash({ a: 1, b: { x: 2, y: 3 } })).toBe(
    payload_hash({ b: { y: 3, x: 2 }, a: 1 }),
  )
})
