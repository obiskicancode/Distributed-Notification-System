import { randomUUID } from "node:crypto"
import type { ConfirmChannel, ConsumeMessage } from "amqplib"
import { process_notification } from "@dns/shared/utils/notification-consumer"
import { worker_api } from "@dns/shared/helpers/worker_api"
import { publish_confirmed } from "@dns/shared/utils/rabbitmq"
jest.mock("@dns/shared/helpers/worker_api", () => ({ worker_api: jest.fn() }))
jest.mock("@dns/shared/utils/rabbitmq", () => ({
  publish_confirmed: jest.fn(),
}))
const message = {
  schema_version: 2,
  notification_id: randomUUID(),
  delivery_id: randomUUID(),
  notification_type: "email",
}
const task = {
  ...message,
  attempt_id: randomUUID(),
  application_id: randomUUID(),
  provider_config_id: randomUUID(),
  attempt: 1,
  recipient: { email: "ada@example.com" },
  template: {
    id: randomUUID(),
    version: 1,
    name: "welcome",
    subject: "Hello",
    body: "Hello",
  },
  variables: {},
}
const channel = () => ({ ack: jest.fn(), nack: jest.fn() })
const delivery = (body: unknown) =>
  ({
    content: Buffer.from(JSON.stringify(body)),
    properties: { headers: {} },
  }) as ConsumeMessage
beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(publish_confirmed).mockResolvedValue(undefined)
})
it("rejects old user-based broker messages", async () => {
  const ch = channel()
  await process_notification(
    ch as unknown as ConfirmChannel,
    delivery({ request_id: "old", user_id: "old" }),
    "email",
    jest.fn(),
  )
  expect(ch.nack).toHaveBeenCalledWith(expect.anything(), false, false)
  expect(worker_api).not.toHaveBeenCalled()
})
it("retries a failed status callback without sending again", async () => {
  const ch = channel(),
    send = jest.fn().mockResolvedValue({ accepted: 1 })
  jest
    .mocked(worker_api)
    .mockResolvedValueOnce({ state: "claimed", task })
    .mockRejectedValueOnce(new Error("Gateway unavailable"))
  await process_notification(
    ch as unknown as ConfirmChannel,
    delivery(message),
    "email",
    send,
  )
  expect(send).toHaveBeenCalledTimes(1)
  const retried = jest.mocked(publish_confirmed).mock.calls[0][3]
  const body = JSON.parse(retried.toString())
  expect(body.completion).toMatchObject({
    accepted: 1,
    attempt_id: task.attempt_id,
  })
  jest.mocked(worker_api).mockResolvedValueOnce({ retry: false })
  await process_notification(
    ch as unknown as ConfirmChannel,
    delivery(body),
    "email",
    send,
  )
  expect(send).toHaveBeenCalledTimes(1)
  expect(ch.ack).toHaveBeenCalledTimes(2)
})
it("does not send an already terminal or concurrently leased job", async () => {
  const ch = channel(),
    send = jest.fn()
  jest
    .mocked(worker_api)
    .mockResolvedValueOnce({ state: "done" })
    .mockResolvedValueOnce({ state: "busy" })
  await process_notification(
    ch as unknown as ConfirmChannel,
    delivery(message),
    "email",
    send,
  )
  await process_notification(
    ch as unknown as ConfirmChannel,
    delivery(message),
    "email",
    send,
  )
  expect(send).not.toHaveBeenCalled()
  expect(publish_confirmed).toHaveBeenCalledTimes(1)
})
it("retains work if confirmed retry publication fails", async () => {
  const ch = channel()
  jest.mocked(worker_api).mockRejectedValue(new Error("Unavailable"))
  jest.mocked(publish_confirmed).mockRejectedValue(new Error("Broker offline"))
  await process_notification(
    ch as unknown as ConfirmChannel,
    delivery(message),
    "email",
    jest.fn(),
  )
  expect(ch.nack).toHaveBeenCalledWith(expect.anything(), false, true)
  expect(ch.ack).not.toHaveBeenCalled()
})
