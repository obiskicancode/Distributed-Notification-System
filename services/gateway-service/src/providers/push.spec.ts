import { config } from "@dns/shared/config/index"
import { send_push_notification } from "../../../push-service/src/utils/send_push"
import { consume_queue } from "../../../push-service/src/queue/rabbitmq"
import {
  consume_notifications,
  NotificationMessage,
} from "@dns/shared/utils/notification-consumer"
import { fetch_template } from "@dns/shared/helpers/fetch_template"

const mockSend = jest.fn()
jest.mock("../../../push-service/node_modules/firebase-admin", () => ({
  __esModule: true,
  default: {
    initializeApp: () => ({ messaging: () => ({ send: mockSend }) }),
    credential: { cert: jest.fn() },
  },
}))
jest.mock("@dns/shared/utils/notification-consumer", () => ({
  consume_notifications: jest.fn(),
}))
jest.mock("@dns/shared/helpers/fetch_template", () => ({
  fetch_template: jest.fn(),
}))

describe("Push delivery outcomes", () => {
  it("propagates Firebase errors", async () => {
    config.FCM_PRIVATE_KEY = "dummy"
    mockSend.mockRejectedValue(new Error("FCM unavailable"))
    await expect(
      send_push_notification({ token: "x".repeat(120), title: "t", body: "b" }),
    ).rejects.toThrow("FCM unavailable")
  })
  it("retains only failed tokens for a partial-batch retry", async () => {
    jest
      .mocked(fetch_template)
      .mockResolvedValue({ subject: "test", body: "body" } as Awaited<
        ReturnType<typeof fetch_template>
      >)
    await consume_queue(jest.fn())
    const deliver = jest.mocked(consume_notifications).mock.calls[0][1]
    const data = {
      request_id: "r",
      user_id: "u",
      delivery_id: "d",
      notification_type: "push",
      template_code: "welcome",
      push_tokens: ["good", "bad"],
    } as NotificationMessage
    const callback = jest
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("device unavailable"))
    await consume_queue(callback)
    const actual = jest.mocked(consume_notifications).mock.calls[1][1]
    await expect(actual(data)).rejects.toThrow()
    expect(data.push_tokens).toEqual(["bad"])
    expect(deliver).toBeDefined()
  })
})
