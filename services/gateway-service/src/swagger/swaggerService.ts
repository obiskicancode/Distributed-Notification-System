import { config as config_vars } from "@dns/shared/config/index"
import health_schema from "@dns/shared/schemas/health-schema"
import discover_service from "@dns/shared/utils/discover_service"
import logger from "@dns/shared/utils/logger"
import { RedisService } from "../providers/redis.provider"
import { INestApplication, Injectable } from "@nestjs/common"
import { HttpAdapterHost } from "@nestjs/core"
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger"
import type {
  OpenAPIObject,
  SchemaObject,
} from "@nestjs/swagger/dist/interfaces/open-api-spec.interface"
import { FastifyReply, FastifyRequest } from "fastify"
import { Fetch } from "../common/fetch"
import { merge_gateway_specs } from "./merge-specs"

@Injectable()
export class SwaggerGateway {
  private readonly CACHE_KEY = "swagger:merged-spec:v2"
  private readonly CACHE_TTL_MS = 60 * 1000

  constructor(
    private readonly cache: RedisService,
    private readonly adapterHost: HttpAdapterHost,
  ) {}

  setup(app: INestApplication) {
    const fastifyApp = this.adapterHost.httpAdapter.getInstance()
    const swaggerConfig = new DocumentBuilder()
      .setTitle("DNS Unified API Documentation")
      .setDescription(
        "Client APIs use bearer access tokens. Login, registration and /health are public. " +
          "Worker status callbacks require x-internal-secret. Email and push delivery run through RabbitMQ; " +
          "their services expose health checks and have no direct send HTTP API.",
      )
      .setVersion("1.0.0")
      .addBearerAuth(
        { type: "http", scheme: "bearer", bearerFormat: "JWT" },
        "JWT-auth",
      )
      .addApiKey(
        { type: "apiKey", in: "header", name: "x-internal-secret" },
        "internal-service",
      )
      .addTag(
        "Notifications",
        "Queue notifications and inspect delivery status",
      )
      .build()

    const gatewayDocument = SwaggerModule.createDocument(app, swaggerConfig)
    // This Fastify route is registered directly and is invisible to Nest's scanner.
    gatewayDocument.paths["/health"] = {
      get: {
        operationId: "gatewayHealth",
        tags: ["Health"],
        summary: "Gateway health check",
        security: [],
        responses: {
          "200": {
            description: "Gateway is running",
            content: {
              "application/json": {
                schema: health_schema.response[200] as SchemaObject,
              },
            },
          },
        },
      },
    }

    fastifyApp.get(
      "/docs/json",
      async (_request: FastifyRequest, reply: FastifyReply) => {
        // Documentation stays available if the cache is unavailable.
        try {
          const cached = await this.cache.get<OpenAPIObject>(this.CACHE_KEY)
          if (cached) return reply.send(cached)
        } catch (err) {
          logger.warn({ err }, "Could not read Swagger cache")
        }

        const serviceNames = [
          config_vars.TEMPLATE_SERVICE,
          config_vars.USER_SERVICE,
        ]
        const unavailable: string[] = []
        const sources = await Promise.all(
          serviceNames.map(async name => {
            try {
              const service = await discover_service(name)
              const request = {
                url: "/docs/json",
                method: "GET",
                headers: {},
                query: {},
              } as FastifyRequest
              const data = await new Fetch(service, request).fetch_service(name)
              if (!data.openapi || !data.paths)
                throw new Error("Invalid OpenAPI document")
              return { name, document: data as unknown as OpenAPIObject }
            } catch (err) {
              unavailable.push(name)
              logger.warn({ err }, `Could not fetch Swagger from ${name}`)
              return undefined
            }
          }),
        )
        const document = merge_gateway_specs(
          gatewayDocument,
          sources.filter(source => source !== undefined),
        )
        if (unavailable.length) {
          // Never cache an incomplete spec for subsequent healthy requests.
          reply.header(
            "X-Documentation-Unavailable-Services",
            unavailable.join(", "),
          )
          reply.header("Cache-Control", "no-store")
        } else {
          try {
            await this.cache.set(this.CACHE_KEY, document, this.CACHE_TTL_MS)
          } catch (err) {
            logger.warn({ err }, "Could not write Swagger cache")
          }
        }
        return reply.send(document)
      },
    )

    SwaggerModule.setup("docs", app, gatewayDocument, {
      // Only /docs/json serves the unified spec; avoid a second, incomplete export.
      raw: false,
      customSiteTitle: "DNS API Documentation",
      customCss: ".swagger-ui .topbar { display: none }",
      swaggerOptions: {
        // Clear the embedded Nest-only spec so the UI fetches the merged document.
        spec: null,
        url: "/docs/json",
        persistAuthorization: true,
        docExpansion: "list",
        filter: true,
        showRequestDuration: true,
      },
    })
  }
}
