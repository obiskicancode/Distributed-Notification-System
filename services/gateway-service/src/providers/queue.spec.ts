import { EventEmitter } from "node:events"
import type { ConfirmChannel, ConsumeMessage } from "amqplib"
import { publish_confirmed } from "@dns/shared/utils/rabbitmq"
import { process_notification } from "@dns/shared/utils/notification-consumer"
import update_status from "@dns/shared/helpers/update_notification_status"

jest.mock("@dns/shared/helpers/update_notification_status", () => ({
  __esModule: true,
  default: jest.fn(),
}))
const status = jest.mocked(update_status)
const data = {
  request_id: "request",
  user_id: "user",
  delivery_id: "delivery",
  notification_type: "email",
  template_code: "welcome",
  email: "a@example.com",
}
function message(content: unknown = data): ConsumeMessage {
  return {
    content: Buffer.from(JSON.stringify(content)),
    properties: { headers: {} },
  } as ConsumeMessage
}
function channel() {
  const emitter = new EventEmitter()
  const ch = Object.assign(emitter, {
    ack: jest.fn(),
    nack: jest.fn(),
    publish: jest.fn(
      (
        _exchange: string,
        _key: string,
        _content: Buffer,
        _options: unknown,
        callback: (err: Error | null) => void,
      ) => {
        callback(null)
        return true
      },
    ),
  })
  return ch
}
describe("Confirmed queue processing", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    status.mockResolvedValue(undefined)
  })
  it("rejects an unroutable publication even when the broker confirms it", async () => {
    const ch = channel()
    ch.publish.mockImplementation(
      (_exchange, _key, _content, options, callback) => {
        ch.emit("return", {
          properties: {
            messageId: (options as { messageId: string }).messageId,
          },
        })
        callback(null)
        return true
      },
    )
    await expect(
      publish_confirmed(
        ch as unknown as ConfirmChannel,
        "exchange",
        "missing",
        Buffer.from("test"),
      ),
    ).rejects.toThrow("No queue")
    expect(ch.listenerCount("return")).toBe(0)
  })
  it("does not resolve publication before the confirmation", async () => {
    const ch = channel()
    let confirm: ((error: Error | null) => void) | undefined
    ch.publish.mockImplementation((_a, _b, _c, _d, callback) => {
      confirm = callback
      return true
    })
    let resolved = false
    const pending = publish_confirmed(
      ch as unknown as ConfirmChannel,
      "exchange",
      "email",
      Buffer.from("test"),
    ).then(() => {
      resolved = true
    })
    await Promise.resolve()
    expect(resolved).toBe(false)
    confirm!(null)
    await pending
    expect(resolved).toBe(true)
  })
  it.each(["email", "push"] as const)(
    "rejects malformed %s JSON without leaking an unacknowledged message",
    async type => {
      const ch = channel()
      const msg = message()
      msg.content = Buffer.from("{")
      await process_notification(
        ch as unknown as ConfirmChannel,
        msg,
        type,
        jest.fn(),
      )
      expect(ch.nack).toHaveBeenCalledWith(msg, false, false)
      expect(ch.ack).not.toHaveBeenCalled()
    },
  )
  it("retries failed sends and only acknowledges after confirmed handoff", async () => {
    const ch = channel()
    const msg = message()
    let confirm: ((error: Error | null) => void) | undefined
    ch.publish.mockImplementation((_a, _b, _c, _d, callback) => {
      confirm = callback
      return true
    })
    const pending = process_notification(
      ch as unknown as ConfirmChannel,
      msg,
      "email",
      jest.fn().mockRejectedValue(new Error("SMTP down")),
    )
    await new Promise(resolve => setImmediate(resolve))
    expect(ch.ack).not.toHaveBeenCalled()
    confirm!(null)
    await pending
    expect(ch.ack).toHaveBeenCalledWith(msg)
    expect(status).not.toHaveBeenCalled()
  })
  it("retains the original when retry publication fails", async () => {
    const ch = channel()
    const msg = message()
    ch.publish.mockImplementation((_a, _b, _c, _d, callback) => {
      callback(new Error("broker nack"))
      return true
    })
    await process_notification(
      ch as unknown as ConfirmChannel,
      msg,
      "email",
      jest.fn().mockRejectedValue(new Error("SMTP down")),
    )
    expect(ch.ack).not.toHaveBeenCalled()
    expect(ch.nack).toHaveBeenCalledWith(msg, false, true)
  })
  it("retries only status after successful delivery", async () => {
    const ch = channel()
    const msg = message()
    const deliver = jest.fn().mockResolvedValue(undefined)
    status.mockRejectedValueOnce(new Error("gateway down"))
    await process_notification(
      ch as unknown as ConfirmChannel,
      msg,
      "email",
      deliver,
    )
    const call = ch.publish.mock.calls[0]
    const retry = message()
    retry.content = call[2]
    retry.properties.headers = (
      call[3] as { headers: Record<string, unknown> }
    ).headers
    await process_notification(
      ch as unknown as ConfirmChannel,
      retry,
      "email",
      deliver,
    )
    expect(deliver).toHaveBeenCalledTimes(1)
    expect(status).toHaveBeenLastCalledWith(
      expect.objectContaining({
        status: "delivered",
        user_id: "user",
        delivery_id: "delivery",
        notification_type: "email",
      }),
    )
  })
  it("marks exhausted failures failed rather than delivered", async () => {
    const ch = channel()
    const msg = message()
    msg.properties.headers = { "x-retry-count": 3 }
    await process_notification(
      ch as unknown as ConfirmChannel,
      msg,
      "email",
      jest.fn().mockRejectedValue(new Error("SMTP down")),
    )
    expect(status).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed" }),
    )
    expect(ch.nack).toHaveBeenCalledWith(msg, false, false)
  })
})
