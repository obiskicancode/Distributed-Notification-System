import { config as config_vars } from "@dns/runtime/config"
import health_schema from "@dns/runtime/http/schemas/health-schema"
import discover_service from "@dns/runtime/discovery/client"
import logger from "@dns/runtime/logging/logger"
import { RedisService } from "../../infrastructure/redis/redis.provider"
import { INestApplication, Injectable } from "@nestjs/common"
import { HttpAdapterHost } from "@nestjs/core"
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger"
import type {
  OpenAPIObject,
  SchemaObject,
} from "@nestjs/swagger/dist/interfaces/open-api-spec.interface"
import { FastifyReply, FastifyRequest } from "fastify"
import { Fetch } from "../../infrastructure/service-clients/proxy.client"
import { merge_gateway_specs } from "./merge-specs"
import { DOCUMENTATION_CACHE_KEY } from "./documentation.constants"

/**
 * Builds and serves the unified OpenAPI document by merging upstream service
 * specs and caching the result in Redis.
 */
@Injectable()
export class SwaggerGateway {
  private readonly CACHE_KEY = DOCUMENTATION_CACHE_KEY
  private readonly CACHE_TTL_MS = 60 * 1000

  constructor(
    private readonly cache: RedisService,
    private readonly adapterHost: HttpAdapterHost,
  ) {}

  /**
   * Registers the gateway's Swagger UI and the unified `/docs/json` endpoint.
   *
   * Documentation remains available when the Redis cache is unavailable, but
   * an incomplete spec is never cached. Only `/docs/json` serves the merged
   * document; the UI is configured to fetch it and ignore the embedded
   * Nest-only export.
   */
  setup(app: INestApplication) {
    const fastifyApp = this.adapterHost.httpAdapter.getInstance()
    const swaggerConfig = new DocumentBuilder()
      .setTitle("DNS Unified API Documentation")
      .setDescription(
        "Operators sign registration requests; applications redeem a single-use, proof-bound activation to receive an encrypted management key. Delivery keys cannot manage credentials or keys. Application backends authenticate with X-API-Key and supply destinations. Templates and provider credentials are application-scoped. Delivery is asynchronous; signed webhooks and status queries report provider acceptance. /health and /docs are public. Internal worker endpoints are excluded.",
      )
      .setVersion("2.0.0")
      .addApiKey(
        {
          type: "apiKey",
          in: "header",
          name: "X-API-Key",
          description: "Application API key; keep it on your backend",
        },
        "application-key",
      )
      .addApiKey(
        {
          type: "apiKey",
          in: "header",
          name: "X-Operator-Signature",
          description:
            "Ed25519 operator signature; also supply X-Operator-Timestamp and X-Operator-Nonce headers",
        },
        "operator-signature",
      )
      .addTag(
        "Notifications",
        "Queue notifications and inspect delivery status",
      )
      .build()

    const gatewayDocument = SwaggerModule.createDocument(app, swaggerConfig)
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
        try {
          const cached = await this.cache.get<OpenAPIObject>(this.CACHE_KEY)
          if (cached) return reply.send(cached)
        } catch (err) {
          logger.warn({ err }, "Could not read Swagger cache")
        }

        const serviceNames = [config_vars.TEMPLATE_SERVICE]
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
      raw: false,
      customSiteTitle: "DNS API Documentation",
      customCss: ".swagger-ui .topbar { display: none }",
      swaggerOptions: {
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
