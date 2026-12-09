import {
  operator_message,
  sign_proof,
} from "@dns/runtime/http/credential-proof"
import { config } from "@dns/runtime/config"
import { ProviderConfigurationsService } from "../src/modules/provider-configurations/provider-configurations.service"
import { ApplicationsController } from "../src/modules/applications/applications.controller"
import { ProvisioningController } from "../src/modules/applications/provisioning.controller"
import { ApiKeysController } from "../src/modules/api-keys/api-keys.controller"
import { ProviderConfigurationsController } from "../src/modules/provider-configurations/provider-configurations.controller"
import { WebhooksController } from "../src/modules/webhooks/webhooks.controller"
import { ApplicationsService } from "../src/modules/applications/applications.service"
import { ApiKeysRepository } from "../src/modules/api-keys/api-keys.repository"
import { ProviderConfigurationsRepository } from "../src/modules/provider-configurations/provider-configurations.repository"
import { WebhooksRepository } from "../src/modules/webhooks/webhooks.repository"
import { randomUUID, generateKeyPairSync } from "node:crypto"
import { ValidationPipe } from "@nestjs/common"
import { APP_GUARD } from "@nestjs/core"
import { Test } from "@nestjs/testing"
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify"
import { ApplicationGuard } from "../src/common/guards/application.guard"
import { RedisService } from "../src/infrastructure/redis/redis.provider"
import { GlobalFilter } from "../src/common/exceptions/filters/global-filter"
import { StoreError } from "../src/common/errors/store-error"
import { SwaggerGateway } from "../src/modules/documentation/documentation.service"
import { SwaggerController } from "../src/modules/documentation/documentation.controller"
import { DOCUMENTATION_CACHE_KEY } from "../src/modules/documentation/documentation.constants"
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger"

jest.mock("@dns/runtime/http/webhook", () => ({
  webhook_target: jest.fn(() => Promise.resolve({})),
}))
const a = randomUUID(),
  b = randomUUID(),
  foreignKey = randomUUID(),
  event = randomUUID()
const operator = generateKeyPairSync("ed25519", {
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
})
const client = generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
})
const encryption = generateKeyPairSync("x25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
})
const activationKeys = {
  signing_public_key: client.publicKey,
  encryption_public_key: encryption.publicKey,
}
function operatorHeaders(
  method: string,
  url: string,
  body?: unknown,
  timestamp = String(Math.floor(Date.now() / 1000)),
  nonce = randomUUID(),
) {
  return {
    "x-operator-timestamp": timestamp,
    "x-operator-nonce": nonce,
    "x-operator-signature": sign_proof(
      operator_message(method, url, timestamp, nonce, body),
      operator.privateKey,
    ),
  }
}
describe("HTTP application management", () => {
  let app: NestFastifyApplication
  const secretConfigs = new Map<string, Record<string, unknown>>()
  const calls = {
    register: jest.fn(),
    issue: jest.fn(),
    update: jest.fn(),
    revoke: jest.fn(),
    retry: jest.fn(),
  }
  const store = {
    authenticate: jest.fn((key: unknown) => {
      if (key === "manage-a" || key === "delivery-a" || key === "manage-b")
        return Promise.resolve({
          id: key === "manage-b" ? b : a,
          name: "App",
          rate_limit: 100,
          key_id: randomUUID(),
          key_role: key === "delivery-a" ? "delivery" : "management",
        })
      return Promise.reject(new StoreError(401, "Invalid key"))
    }),
    claim_operator_nonce: jest.fn(() => Promise.resolve(true)),
    audit_security: jest.fn(() => Promise.resolve()),
    issue_activation: jest.fn(() =>
      Promise.resolve({ activation_token: "single-use-token" }),
    ),
    revoke_activation: jest.fn(() => Promise.resolve()),
    activate_application: jest.fn(() =>
      Promise.resolve({ encrypted_key: { ciphertext: "encrypted" } }),
    ),
    rotate_key: jest.fn(() =>
      Promise.resolve({
        key_id: randomUUID(),
        api_key: "replacement",
        role: "delivery",
      }),
    ),
    revoke_all_keys: jest.fn(() => Promise.resolve()),
    audit_page: jest.fn(() =>
      Promise.resolve({ items: [], pagination: { total: 0 } }),
    ),
    register_application: jest.fn((name: string, rate_limit = 100) => {
      calls.register(name, rate_limit)
      return Promise.resolve({
        application: { id: a, name, rate_limit },
        activation: { activation_token: "single-use-token" },
      })
    }),
    application_details: jest.fn((id: string) =>
      Promise.resolve({ id, name: "App", rate_limit: 100, enabled: true }),
    ),
    application_page: jest.fn(() =>
      Promise.resolve({
        items: [{ id: a, name: "App" }],
        pagination: { limit: 25, offset: 0, total: 1 },
      }),
    ),
    update_application: jest.fn((id: string, data: unknown) => {
      calls.update(id, data)
      return Promise.resolve({ id, ...(data as object) })
    }),
    set_enabled: jest.fn(() => Promise.resolve()),
    issue_key: jest.fn((id: string, role = "delivery") => {
      calls.issue(id, role)
      return Promise.resolve({
        key_id: randomUUID(),
        api_key: "new-secret",
        role,
      })
    }),
    keys: jest.fn(() =>
      Promise.resolve({
        items: [{ key_id: randomUUID(), role: "delivery" }],
        pagination: { total: 1, limit: 25, offset: 0 },
      }),
    ),
    revoke_application_key: jest.fn((id: string, key: string) => {
      calls.revoke(id, key)
      return key === foreignKey
        ? Promise.reject(new StoreError(404, "API key not found"))
        : Promise.resolve()
    }),
    configure: jest.fn(
      (id: string, kind: string, settings: Record<string, unknown>) => {
        secretConfigs.set(id + kind, settings)
        return Promise.resolve({ config_id: randomUUID(), kind })
      },
    ),
    configurations: jest.fn(() =>
      Promise.resolve([{ config_id: randomUUID(), kind: "email" }]),
    ),
    configuration_summary: jest.fn((id: string, kind: string) =>
      Promise.resolve({
        kind,
        configuration: { host: secretConfigs.get(id + kind)?.host },
      }),
    ),
    remove_configuration: jest.fn(() => Promise.resolve()),
    webhook_page: jest.fn(() =>
      Promise.resolve({
        items: [{ id: event, status: "failed" }],
        pagination: { limit: 25, offset: 0, total: 1 },
      }),
    ),
    retry_webhook: jest.fn((id: string, eventId: string) => {
      calls.retry(id, eventId)
      return id === a
        ? Promise.resolve({
            event_id: eventId,
            status: "pending",
            generation: 2,
          })
        : Promise.reject(new StoreError(404, "Webhook delivery not found"))
    }),
  }
  const redis = {
    client: { eval: jest.fn(() => Promise.resolve(1)) },
    get: jest.fn(() => Promise.resolve()),
    set: jest.fn(() => Promise.resolve()),
  }
  beforeAll(async () => {
    config.OPERATOR_PUBLIC_KEY = operator.publicKey
    const module = await Test.createTestingModule({
      controllers: [
        SwaggerController,
        ApplicationsController,
        ProvisioningController,
        ApiKeysController,
        ProviderConfigurationsController,
        WebhooksController,
      ],
      providers: [
        SwaggerGateway,
        ProviderConfigurationsService,
        { provide: ApplicationsService, useValue: store },
        { provide: ApiKeysRepository, useValue: store },
        { provide: ProviderConfigurationsRepository, useValue: store },
        { provide: WebhooksRepository, useValue: store },
        { provide: RedisService, useValue: redis },
        { provide: APP_GUARD, useClass: ApplicationGuard },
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
  const request = (
    method: string,
    path: string,
    key?: string,
    body?: Record<string, unknown>,
  ) =>
    app.inject({
      method: method as "GET",
      url: "/api/v1" + path,
      headers: key ? { "x-api-key": key } : {},
      ...(body === undefined ? {} : { payload: body }),
    })
  it("requires signed operator registration and returns an activation grant", async () => {
    expect(
      (await request("POST", "/applications", undefined, { name: "Orders" }))
        .statusCode,
    ).toBe(401)
    expect(
      (await request("POST", "/applications", "manage-a", { name: "Orders" }))
        .statusCode,
    ).toBe(401)
    const result = await app.inject({
      method: "POST",
      url: "/api/v1/applications",
      headers: operatorHeaders("POST", "/api/v1/applications", {
        name: "Orders",
        ...activationKeys,
      }),
      payload: { name: "Orders", ...activationKeys },
    })
    expect(result.statusCode).toBe(201)
    expect(result.json().data.activation.activation_token).toBe(
      "single-use-token",
    )
    expect(result.json().data.key).toBeUndefined()
    expect((await request("GET", "/applications", "manage-a")).statusCode).toBe(
      401,
    )
  })
  it("rejects stolen bearer tokens, stale proofs, tampering and replayed operator nonces", async () => {
    const url = "/api/v1/applications",
      body = { name: "Orders", ...activationKeys }
    expect(
      (
        await app.inject({
          method: "POST",
          url,
          headers: { "x-provisioning-token": "old-token" },
          payload: body,
        })
      ).statusCode,
    ).toBe(401)
    expect(
      (
        await app.inject({
          method: "POST",
          url,
          headers: operatorHeaders("POST", url, body, "1000000000"),
          payload: body,
        })
      ).statusCode,
    ).toBe(401)
    expect(
      (
        await app.inject({
          method: "POST",
          url,
          headers: operatorHeaders("POST", url, body),
          payload: { ...body, rate_limit: 999 },
        })
      ).statusCode,
    ).toBe(401)
    store.claim_operator_nonce.mockResolvedValueOnce(false)
    expect(
      (
        await app.inject({
          method: "POST",
          url,
          headers: operatorHeaders("POST", url, body),
          payload: body,
        })
      ).statusCode,
    ).toBe(401)
  })
  it("exposes activation, key rotation and audit routes with appropriate authorization", async () => {
    const url = `/applications/${a}/activate`
    const payload = {
      activation_token: `act_${randomUUID()}.${"a".repeat(43)}`,
      signature: "a".repeat(86),
    }
    expect((await request("POST", url, undefined, payload)).statusCode).toBe(
      201,
    )
    expect(
      (
        await request(
          "POST",
          `/applications/me/keys/${foreignKey}/rotate`,
          "delivery-a",
          {},
        )
      ).statusCode,
    ).toBe(403)
    expect(
      (
        await request(
          "POST",
          `/applications/me/keys/${foreignKey}/rotate`,
          "manage-a",
          {},
        )
      ).statusCode,
    ).toBe(201)
    expect(
      (await request("GET", "/applications/me/audit-events", "delivery-a"))
        .statusCode,
    ).toBe(403)
    expect(
      (await request("GET", "/applications/me/audit-events", "manage-a"))
        .statusCode,
    ).toBe(200)
  })
  it("allows public documentation health without weakening application authentication", async () => {
    const authenticated = store.authenticate.mock.calls.length
    for (const key of [undefined, "invalid-key"]) {
      const response = await request("GET", "/swagger/health", key)
      expect(response.statusCode).toBe(200)
      expect(response.json()).toMatchObject({
        success: true,
        data: { cached: false },
      })
    }
    expect(store.authenticate.mock.calls.length).toBe(authenticated)
    expect(redis.get).toHaveBeenCalledWith(DOCUMENTATION_CACHE_KEY)
    expect((await request("GET", "/applications/me")).statusCode).toBe(401)
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    )
    expect(document.paths["/api/v1/swagger/health"].get?.security).toEqual([])
  })
  it("restricts setup endpoints to management keys", async () => {
    for (const path of [
      "/applications/me",
      "/applications/me/keys",
      "/applications/me/configurations",
      "/applications/me/webhook-deliveries",
    ]) {
      expect((await request("GET", path, "delivery-a")).statusCode).toBe(403)
      expect((await request("GET", path, "manage-a")).statusCode).toBe(200)
    }
  })
  it("does not let applications change quotas or select another tenant", async () => {
    expect(
      (
        await request("PATCH", "/applications/me", "manage-a", {
          name: "Renamed",
        })
      ).statusCode,
    ).toBe(200)
    expect(calls.update).toHaveBeenCalledWith(a, { name: "Renamed" })
    expect(
      (
        await request("PATCH", "/applications/me", "manage-a", {
          rate_limit: 9999,
        })
      ).statusCode,
    ).toBe(400)
    expect(
      (await request("GET", `/applications/${b}`, "manage-a")).statusCode,
    ).toBe(401)
  })
  it("supports scoped key creation, metadata listing and revocation", async () => {
    const issued = await request("POST", "/applications/me/keys", "manage-a", {
      role: "delivery",
    })
    expect(issued.statusCode).toBe(201)
    expect(issued.json().data.api_key).toBe("new-secret")
    expect(calls.issue).toHaveBeenCalledWith(a, "delivery")
    const listed = await request("GET", "/applications/me/keys", "manage-a")
    expect(listed.body).not.toContain("new-secret")
    expect(listed.body).not.toContain("secret_hash")
    expect(
      (
        await request(
          "DELETE",
          `/applications/me/keys/${foreignKey}`,
          "manage-a",
        )
      ).statusCode,
    ).toBe(404)
  })
  it("validates provider settings, stores them for the authenticated app and never reads secrets back", async () => {
    const settings = {
      host: "smtp.example.test",
      port: 587,
      secure: false,
      user: "smtp-user",
      password: "private-password",
      from: "Orders <orders@example.test>",
    }
    const saved = await request(
      "PUT",
      "/applications/me/configurations/email",
      "manage-a",
      settings,
    )
    expect(saved.statusCode).toBe(200)
    expect(saved.body).not.toContain("private-password")
    expect(secretConfigs.get(a + "email")).toMatchObject(settings)
    const read = await request(
      "GET",
      "/applications/me/configurations/email",
      "manage-a",
    )
    expect(read.body).not.toContain("private-password")
    expect(read.body).not.toContain("ciphertext")
    expect(
      (
        await request(
          "PUT",
          "/applications/me/configurations/email",
          "delivery-a",
          settings,
        )
      ).statusCode,
    ).toBe(403)
    expect(
      (
        await request(
          "PUT",
          "/applications/me/configurations/push",
          "manage-a",
          {
            project_id: "project",
            client_email: "service@example.test",
            private_key: "invalid",
          },
        )
      ).statusCode,
    ).toBe(400)
    const { privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    })
    const push = await request(
      "PUT",
      "/applications/me/configurations/push",
      "manage-a",
      {
        project_id: "project",
        client_email: "service@example.test",
        private_key: privateKey,
      },
    )
    expect(push.statusCode).toBe(200)
    expect(push.body).not.toContain("PRIVATE KEY")
    expect(
      (
        await request(
          "GET",
          "/applications/me/configurations/invalid",
          "manage-a",
        )
      ).statusCode,
    ).toBe(400)
  })
  it("returns a generated webhook secret once and supports deactivation", async () => {
    const result = await request(
      "PUT",
      "/applications/me/configurations/webhook",
      "manage-a",
      { url: "https://hooks.example.test/notifications" },
    )
    expect(result.statusCode).toBe(200)
    expect(result.json().data.signing_secret.length).toBeGreaterThanOrEqual(32)
    expect(
      (
        await request(
          "GET",
          "/applications/me/configurations/webhook",
          "manage-a",
        )
      ).body,
    ).not.toContain(result.json().data.signing_secret)
    expect(
      (
        await request(
          "DELETE",
          "/applications/me/configurations/webhook",
          "manage-a",
        )
      ).statusCode,
    ).toBe(204)
  })
  it("lists webhook outcomes and scopes retry requests", async () => {
    expect(
      (
        await request(
          "POST",
          `/applications/me/webhook-deliveries/${event}/retry`,
          "manage-a",
        )
      ).statusCode,
    ).toBe(202)
    expect(calls.retry).toHaveBeenCalledWith(a, event)
    expect(
      (
        await request(
          "POST",
          `/applications/me/webhook-deliveries/${event}/retry`,
          "manage-b",
        )
      ).statusCode,
    ).toBe(404)
    expect(
      (await request("GET", "/applications/me/keys?limit=101", "manage-a"))
        .statusCode,
    ).toBe(400)
  })
  it("offers operator recovery without a CLI and documents the endpoints", async () => {
    const recovered = await app.inject({
      method: "POST",
      url: `/api/v1/applications/${a}/activations`,
      headers: operatorHeaders(
        "POST",
        `/api/v1/applications/${a}/activations`,
        activationKeys,
      ),
      payload: activationKeys,
    })
    expect(recovered.statusCode).toBe(201)
    const script = await app.inject({
      method: "GET",
      url: "/docs/swagger-ui-init.js",
    })
    expect(script.body).toContain("X-Operator-Signature")
    expect(script.body).toContain(
      "/api/v1/applications/me/configurations/email",
    )
    expect(script.body).toContain("EmailConfigurationDto")
  })
})
