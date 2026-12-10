import { require_internal_secret } from "@dns/runtime/http/internal-auth"
import { config } from "@dns/runtime/config"
import * as STATUS_CODES from "@dns/runtime/http/constants/status-codes"
import * as SYSTEM_MESSAGES from "@dns/runtime/http/constants/system-message"
import health_schema from "@dns/runtime/http/schemas/health-schema"
import { setup_graceful_shutdown } from "@dns/runtime/shutdown"
import logger from "@dns/runtime/logging/logger"
import { ValidationPipe } from "@nestjs/common"
import { NestFactory } from "@nestjs/core"
import {
  FastifyAdapter,
  NestFastifyApplication,
} from "@nestjs/platform-fastify"
import helmet from "helmet"
import { AppModule } from "./app.module"
import { Database } from "./infrastructure/database/database"

async function migrate() {
  const database = new Database()
  try {
    await database.initialize()
  } finally {
    await database.close()
  }
}

async function bootstrap() {
  require_internal_secret()
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
  )

  app.use(helmet())

  app.enableCors({
    credentials: true,
    origin: (origin, cb) => {
      if (!origin || config.ALLOWED_ORIGINS.includes(origin))
        return cb(null, true)

      return cb(new Error(SYSTEM_MESSAGES.CORS_ORIGIN_NOT_ALLOWED), false)
    },
  })

  const instance = app.getHttpAdapter().getInstance()

  app.setGlobalPrefix("api/v1", {
    exclude: ["/health"],
  })

  instance.get("/health", { schema: health_schema }, (_req, reply) => {
    reply.send({
      success: true,
      status_code: STATUS_CODES.OK,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    })
  })

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  )

  const { SwaggerGateway } = await import(
    "./modules/documentation/documentation.service"
  )
  const swaggerGateway = app.get(SwaggerGateway)
  swaggerGateway.setup(app)

  await app.listen(config.GATEWAY_SERVICE_PORT, config.HOST)
  logger.info(`API Gateway listening on PORT ${config.GATEWAY_SERVICE_PORT}`)

  setup_graceful_shutdown([
    {
      cleanup: async () => {
        await app.close()
      },
      timeout: 15000,
    },
  ])
}

if (process.argv[2] === "migrate")
  void migrate().catch(error => {
    logger.error(error, "Gateway database migration failed")
    process.exitCode = 1
  })
else void bootstrap()
