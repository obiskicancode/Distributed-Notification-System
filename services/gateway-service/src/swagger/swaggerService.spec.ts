import { runInNewContext } from "node:vm"
import { Test } from "@nestjs/testing"
import {
  FastifyAdapter,
  NestFastifyApplication,
} from "@nestjs/platform-fastify"
import type {
  OpenAPIObject,
  SchemaObject,
} from "@nestjs/swagger/dist/interfaces/open-api-spec.interface"
import discover_service from "@dns/shared/utils/discover_service"
import { Fetch } from "../common/fetch"
import { NotificationsController } from "../modules/notifications/notifications.controller"
import { NotificationsService } from "../modules/notifications/notifications.service"
import { RedisService } from "../providers/redis.provider"
import { SwaggerGateway } from "./swaggerService"
import { merge_gateway_specs } from "./merge-specs"

jest.mock("@dns/shared/utils/discover_service", () => ({
  __esModule: true,
  default: jest.fn(),
}))

function workerSpec(name: string): OpenAPIObject {
  const group = name === "user-service" ? "users" : "templates"
  return {
    openapi: "3.0.3",
    info: { title: name, version: "1" },
    servers: [{ url: `http://${name}:3000` }],
    paths: {
      "/health": { get: { responses: { "200": { description: "worker" } } } },
      [`/api/v1/${group}/`]: {
        get: {
          security: [{ "internal-service": [] }],
          parameters: [
            {
              name: "x-user-id",
              in: "header",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: name,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Result" },
                },
              },
            },
          },
        },
      },
      ...(group === "users" && {
        "/api/v1/auth/login": {
          post: { responses: { "200": { description: "login" } } },
        },
      }),
    },
    components: { schemas: { Result: { type: "object", description: name } } },
  }
}

// Resolve every local reference, including refs nested inside imported components.
function checkRefs(value: unknown, root: unknown) {
  if (!value || typeof value !== "object") return
  for (const [key, child] of Object.entries(value)) {
    if (key === "$ref" && typeof child === "string" && child.startsWith("#/")) {
      const resolved = child
        .slice(2)
        .split("/")
        .reduce(
          (obj: unknown, part): unknown =>
            (obj as Record<string, unknown> | undefined)?.[
              part.replace(/~1/g, "/").replace(/~0/g, "~")
            ],
          root,
        )
      expect(resolved).toBeDefined()
    } else checkRefs(child, root)
  }
}

describe("Unified OpenAPI documentation", () => {
  let app: NestFastifyApplication
  const cache = { get: jest.fn(), set: jest.fn() }
  let fetch: jest.SpyInstance
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [NotificationsController],
      providers: [
        SwaggerGateway,
        { provide: RedisService, useValue: cache },
        { provide: NotificationsService, useValue: {} },
      ],
    }).compile()
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    )
    app.setGlobalPrefix("api/v1")
    app.get(SwaggerGateway).setup(app)
    await app.init()
    await app.getHttpAdapter().getInstance().ready()
  })
  beforeEach(() => {
    jest.clearAllMocks()
    cache.get.mockResolvedValue(undefined)
    cache.set.mockResolvedValue(undefined)
    jest
      .mocked(discover_service)
      .mockResolvedValue({} as Awaited<ReturnType<typeof discover_service>>)
    fetch = jest
      .spyOn(Fetch.prototype, "fetch_service")
      .mockImplementation(name =>
        Promise.resolve(workerSpec(name) as unknown as Record<string, unknown>),
      )
  })
  afterEach(() => fetch.mockRestore())
  afterAll(async () => app.close())

  it("documents real notification payloads, response shapes and authentication", async () => {
    const response = await app.inject({ method: "GET", url: "/docs/json" })
    expect(response.statusCode).toBe(200)
    const spec = response.json<OpenAPIObject>()
    expect(spec.info.title).toBe("DNS Unified API Documentation")
    const create = spec.components!.schemas!
      .CreateNotificationDto as SchemaObject
    expect(create.required).toEqual(
      expect.arrayContaining([
        "notification_type",
        "user_id",
        "variables",
        "request_id",
        "template_code",
      ]),
    )
    expect(create.required).not.toContain("priority")
    expect(create.properties!.priority).toMatchObject({
      type: "integer",
      minimum: 0,
      maximum: 10,
    })
    const update = spec.components!.schemas!
      .UpdateNotificationStatusDto as SchemaObject
    expect(update.required).toEqual(
      expect.arrayContaining([
        "user_id",
        "delivery_id",
        "request_id",
        "status",
      ]),
    )
    expect(
      spec.paths["/api/v1/notifications/{notification_preference}/status"].post!
        .security,
    ).toEqual([{ "internal-service": [] }])
    const get = spec.paths["/api/v1/notifications/{request_id}"].get!
    expect(get.security).toEqual(
      expect.arrayContaining([{ "JWT-auth": [] }, { "internal-service": [] }]),
    )
    expect(get.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "notification_type" }),
        expect.objectContaining({ name: "user_id" }),
      ]),
    )
    expect(get.responses["200"]).toHaveProperty(
      "content.application/json.schema",
    )
    expect(spec.paths["/api/v1/auth/login"].post!.security).toEqual([])
    expect(spec.paths["/api/v1/users/"].get!.security).toEqual([
      { "JWT-auth": [] },
    ])
    expect(spec.paths["/api/v1/users/"].get!.parameters).toEqual([])
    expect(spec.paths["/health"].get!.operationId).toBe("gatewayHealth")
    expect(spec.paths["/health"].get!.security).toEqual([])
    expect(spec.servers).toEqual([{ url: "/", description: "API Gateway" }])
    checkRefs(spec, spec)
    expect(cache.set).toHaveBeenCalledWith(expect.any(String), spec, 60000)
  })

  it("serves cached complete documents without downstream calls", async () => {
    cache.get.mockResolvedValue({ openapi: "3.0.3", paths: {} })
    const response = await app.inject({ method: "GET", url: "/docs/json" })
    expect(response.statusCode).toBe(200)
    expect(fetch).not.toHaveBeenCalled()
  })

  it("does not cache missing services and recovers on the next request", async () => {
    fetch.mockRejectedValueOnce(new Error("service offline"))
    const partial = await app.inject({ method: "GET", url: "/docs/json" })
    expect(partial.statusCode).toBe(200)
    expect(partial.headers["x-documentation-unavailable-services"]).toBe(
      "template-service",
    )
    expect(partial.headers["cache-control"]).toBe("no-store")
    expect(cache.set).not.toHaveBeenCalled()
    const recovered = await app.inject({ method: "GET", url: "/docs/json" })
    expect(recovered.json().paths).toHaveProperty("/api/v1/templates/")
    expect(
      recovered.headers["x-documentation-unavailable-services"],
    ).toBeUndefined()
    expect(cache.set).toHaveBeenCalledTimes(1)
  })

  it("serves fresh documentation when Redis reads and writes fail", async () => {
    cache.get.mockRejectedValue(new Error("Redis offline"))
    cache.set.mockRejectedValue(new Error("Redis offline"))
    const response = await app.inject({ method: "GET", url: "/docs/json" })
    expect(response.statusCode).toBe(200)
    expect(response.json().paths).toHaveProperty("/api/v1/users/")
  })

  it("configures Swagger UI to load the unified spec instead of the embedded gateway spec", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/docs/swagger-ui-init.js",
    })
    expect(response.statusCode).toBe(200)
    const bundle = Object.assign(
      jest.fn(() => ({})),
      { presets: { apis: {} }, plugins: { DownloadUrl: {} } },
    )
    const window = {
      location: { search: "", origin: "http://localhost:3000" },
      onload: () => {},
    }
    runInNewContext(response.body, {
      window,
      SwaggerUIBundle: bundle,
      SwaggerUIStandalonePreset: {},
    })
    window.onload()
    expect(bundle).toHaveBeenCalledWith(
      expect.objectContaining({ url: "/docs/json", spec: null }),
    )
    expect(
      (await app.inject({ method: "GET", url: "/docs-json" })).statusCode,
    ).toBe(404)
  })
})

it("keeps colliding downstream component names and their references separate", () => {
  const gateway: OpenAPIObject = {
    openapi: "3.0.3",
    info: { title: "gateway", version: "1" },
    paths: {},
  }
  const sources = ["user-service", "template-service"].map(name => ({
    name,
    document: workerSpec(name),
  }))
  const merged = merge_gateway_specs(gateway, sources)
  expect(merged.components!.schemas!.user_service_Result).toMatchObject({
    description: "user-service",
  })
  expect(merged.components!.schemas!.template_service_Result).toMatchObject({
    description: "template-service",
  })
  checkRefs(merged, merged)
  expect(gateway.paths).toEqual({})
  expect(sources[0].document.paths["/api/v1/users/"].get!.security).toEqual([
    { "internal-service": [] },
  ])
})
