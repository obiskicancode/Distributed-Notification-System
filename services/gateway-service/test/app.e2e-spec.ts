import { ValidationPipe } from "@nestjs/common"
import { APP_GUARD } from "@nestjs/core"
import { JwtService } from "@nestjs/jwt"
import {
  FastifyAdapter,
  NestFastifyApplication,
} from "@nestjs/platform-fastify"
import { Test } from "@nestjs/testing"
import { config } from "@dns/shared/config/index"
import { AuthGuard } from "../src/modules/auth/guards/auth.guard"
import { NotificationsController } from "../src/modules/notifications/notifications.controller"
import { NotificationsService } from "../src/modules/notifications/notifications.service"
import { UserService } from "../src/modules/user/user.service"
import { RabbitMQProvider } from "../src/providers/rabbitmq.provider"
import { RedisService } from "../src/providers/redis.provider"

const owner = "11111111-1111-4111-8111-111111111111"
const other = "22222222-2222-4222-8222-222222222222"
const payload = {
  notification_type: "email",
  user_id: owner,
  request_id: "request",
  template_code: "welcome",
  variables: {},
}
describe("Notification HTTP authentication and ownership", () => {
  let app: NestFastifyApplication
  const records = new Map<string, unknown>()
  const jwt = new JwtService({ secret: "test-access-secret" })
  const token = jwt.sign({ sub: owner })
  const broker = { publish: jest.fn().mockResolvedValue(undefined) }
  beforeAll(async () => {
    config.JWT_ACCESS_SECRET = "test-access-secret"
    config.INTERNAL_SERVICE_SECRET = "test-internal-secret"
    const module = await Test.createTestingModule({
      controllers: [NotificationsController],
      providers: [
        NotificationsService,
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: JwtService, useValue: jwt },
        {
          provide: UserService,
          useValue: {
            get_user: jest.fn((id: string) =>
              Promise.resolve({
                id,
                email: "test@example.com",
                preferences: { email_notification_enabled: true },
              }),
            ),
          },
        },
        { provide: RabbitMQProvider, useValue: broker },
        {
          provide: RedisService,
          useValue: {
            get: (key: string) => Promise.resolve(records.get(key)),
            reserve: (key: string, value: unknown) => {
              if (records.has(key)) return Promise.resolve(false)
              records.set(key, value)
              return Promise.resolve(true)
            },
            release: (key: string) => {
              records.delete(key)
              return Promise.resolve()
            },
            update_status: () => Promise.resolve(false),
          },
        },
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
    await app.init()
    await app.getHttpAdapter().getInstance().ready()
  })
  afterAll(async () => {
    await app.close()
  })
  it("requires authentication", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/notifications/send",
      payload,
    })
    expect(response.statusCode).toBe(401)
  })
  it("rejects cross-user sends", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/notifications/send",
      headers: { authorization: `Bearer ${token}` },
      payload: { ...payload, user_id: other },
    })
    expect(response.statusCode).toBe(403)
    expect(broker.publish).not.toHaveBeenCalled()
  })
  it("queues and retrieves a notification for its owner", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/notifications/send",
      headers: { authorization: `Bearer ${token}` },
      payload,
    })
    expect(response.statusCode).toBe(202)
    const result = await app.inject({
      method: "GET",
      url: "/api/v1/notifications/request",
      headers: { authorization: `Bearer ${token}` },
    })
    expect(result.statusCode).toBe(200)
    expect(result.json().data.user_id).toBe(owner)
    expect(result.json().data).not.toHaveProperty("delivery_id")
  })
  it("hides the record from other authenticated users", async () => {
    const result = await app.inject({
      method: "GET",
      url: `/api/v1/notifications/request?user_id=${owner}`,
      headers: { authorization: `Bearer ${jwt.sign({ sub: other })}` },
    })
    expect(result.statusCode).toBe(404)
  })
  it("does not allow a user token to update delivery status", async () => {
    const result = await app.inject({
      method: "POST",
      url: "/api/v1/notifications/email/status",
      headers: { authorization: `Bearer ${token}` },
      payload: {},
    })
    expect(result.statusCode).toBe(401)
  })
})
