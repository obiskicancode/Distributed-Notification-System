import { Test } from "@nestjs/testing"
import {
  FastifyAdapter,
  NestFastifyApplication,
} from "@nestjs/platform-fastify"
import { config } from "@dns/shared/config/index"
import { AppModule } from "./app.module"
import { ConsulProvider } from "./providers/consul.provider"
import { SwaggerGateway } from "./swagger/swaggerService"

const integration =
  process.env.TEST_REDIS_PORT && process.env.TEST_RABBITMQ_URL
    ? describe
    : describe.skip
integration("Complete gateway wiring", () => {
  let app: NestFastifyApplication
  beforeAll(async () => {
    config.REDIS_HOST = "127.0.0.1"
    config.REDIS_PORT = Number(process.env.TEST_REDIS_PORT)
    config.RABBITMQ_CONNECTION_URL = process.env.TEST_RABBITMQ_URL!
    config.INTERNAL_SERVICE_SECRET = "integration-secret"
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConsulProvider)
      .useValue({})
      .compile()
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    )
    app.setGlobalPrefix("api/v1")
    app.get(SwaggerGateway).setup(app)
    await app.init()
    await app.getHttpAdapter().getInstance().ready()
  })
  afterAll(async () => {
    if (app) await app.close()
  })
  it("initializes Redis, RabbitMQ, Swagger and global authentication together", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/notifications/unknown",
    })
    expect(response.statusCode).toBe(401)
    const docs = await app.inject({ method: "GET", url: "/docs" })
    expect(docs.statusCode).toBe(200)
  })
})
