import { NotificationsService } from "./notifications.service"
import { NotificationType } from "./dto/notification.dto"
import { RedisService } from "../../providers/redis.provider"
import { RabbitMQProvider } from "../../providers/rabbitmq.provider"
import { UserService } from "../user/user.service"

const payload = {
  notification_type: NotificationType.EMAIL,
  user_id: "user-a",
  request_id: "request-a",
  template_code: "welcome",
  variables: {},
}

describe("Notification reservations", () => {
  const records = new Map<string, unknown>()
  const cache = {
    get: jest.fn((key: string) => Promise.resolve(records.get(key))),
    reserve: jest.fn((key: string, value: unknown) => {
      if (records.has(key)) return Promise.resolve(false)
      records.set(key, value)
      return Promise.resolve(true)
    }),
    release: jest.fn((key: string) => {
      records.delete(key)
      return Promise.resolve()
    }),
    update_status: jest.fn(),
  }
  const broker = { publish: jest.fn() }
  const users = { get_user: jest.fn() }
  let service: NotificationsService

  beforeEach(() => {
    records.clear()
    jest.clearAllMocks()
    broker.publish.mockResolvedValue(undefined)
    users.get_user.mockResolvedValue({
      id: "user-a",
      email: "test@example.com",
      preferences: {
        email_notification_enabled: true,
        push_notification_enabled: true,
      },
    })
    service = new NotificationsService(
      cache as unknown as RedisService,
      broker as unknown as RabbitMQProvider,
      users as unknown as UserService,
    )
  })

  it("publishes once for concurrent duplicate requests", async () => {
    await Promise.all([
      service.handle_notification(payload),
      service.handle_notification(payload),
    ])
    expect(broker.publish).toHaveBeenCalledTimes(1)
  })

  it("releases a rejected publication so the same ID can be retried", async () => {
    broker.publish.mockRejectedValueOnce(new Error("broker down"))
    await expect(service.handle_notification(payload)).rejects.toThrow()
    expect(records.size).toBe(0)
    await expect(service.handle_notification(payload)).resolves.toMatchObject({
      success: true,
    })
    expect(broker.publish).toHaveBeenCalledTimes(2)
  })

  it("keeps identical IDs independent across users and channels", async () => {
    await service.handle_notification(payload)
    await service.handle_notification({ ...payload, user_id: "user-b" })
    await service.handle_notification({
      ...payload,
      notification_type: NotificationType.PUSH,
    })
    expect(broker.publish).toHaveBeenCalledTimes(3)
  })

  it("does not expose the worker delivery credential", async () => {
    await service.handle_notification(payload)
    const result = await service.get_status(
      payload.request_id,
      payload.user_id,
      payload.notification_type,
    )
    expect(result.data).not.toHaveProperty("delivery_id")
  })

  it("cannot retrieve another user's record", async () => {
    await service.handle_notification(payload)
    await expect(
      service.get_status(
        payload.request_id,
        "user-b",
        payload.notification_type,
      ),
    ).rejects.toThrow()
  })

  it("rejects a status update without a matching reservation", async () => {
    cache.update_status.mockResolvedValue(false)
    await expect(
      service.update_status(NotificationType.EMAIL, {
        request_id: "unknown",
        user_id: "user-a",
        delivery_id: "wrong",
        status: "delivered" as never,
      }),
    ).rejects.toThrow()
  })
})
