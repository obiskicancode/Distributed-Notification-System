import type { FastifyRequest } from "fastify"
import { NotificationsController } from "./notifications.controller"
import { NotificationsService } from "./notifications.service"
import { NotificationType } from "./dto/notification.dto"

const payload = {
  notification_type: NotificationType.EMAIL,
  user_id: "user-b",
  request_id: "r",
  template_code: "welcome",
  variables: {},
}
describe("Notification authorization", () => {
  const service = { handle_notification: jest.fn(), get_status: jest.fn() }
  const controller = new NotificationsController(
    service as unknown as NotificationsService,
  )
  it("rejects sending to another user", () => {
    const req = { user: { id: "user-a" } } as unknown as FastifyRequest & {
      user: IUser
    }
    expect(() => controller.queueNotification(payload, req)).toThrow(
      "another user",
    )
    expect(service.handle_notification).not.toHaveBeenCalled()
  })
  it("uses the authenticated owner even if a query spoofs another user", () => {
    const req = { user: { id: "user-a" } } as unknown as FastifyRequest & {
      user: IUser
    }
    void controller.getStatus("r", req, NotificationType.PUSH, "user-b")
    expect(service.get_status).toHaveBeenCalledWith(
      "r",
      "user-a",
      NotificationType.PUSH,
    )
  })
})
