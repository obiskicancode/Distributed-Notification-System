import assert from "node:assert/strict"
import { test, after } from "node:test"
import { config } from "../shared/dist/config/index.js"
import {
  get_rabbitmq_channel,
  assert_notification_queues,
  publish_confirmed,
  close_rabbitmq_connection,
} from "../shared/dist/utils/rabbitmq.js"

const enabled = Boolean(process.env.TEST_RABBITMQ_URL)
after(async () => {
  await close_rabbitmq_connection()
})
test(
  "RabbitMQ confirms routed messages and rejects missing routes",
  { skip: !enabled },
  async () => {
    config.NOTIFICATION_EXCHANGE = `audit.${process.pid}`
    config.EMAIL_ROUTING_KEY = `audit-email-${process.pid}`
    config.PUSH_ROUTING_KEY = `audit-push-${process.pid}`
    const ch = await get_rabbitmq_channel(process.env.TEST_RABBITMQ_URL)
    await assert_notification_queues(ch)
    const payload = Buffer.from(JSON.stringify({ request_id: "audit" }))
    await publish_confirmed(
      ch,
      config.NOTIFICATION_EXCHANGE,
      config.EMAIL_ROUTING_KEY,
      payload,
    )
    const msg = await ch.get(`${config.EMAIL_ROUTING_KEY}.queue`)
    assert.ok(msg)
    assert.deepEqual(JSON.parse(msg.content.toString()), {
      request_id: "audit",
    })
    ch.ack(msg)
    await assert.rejects(
      publish_confirmed(ch, config.NOTIFICATION_EXCHANGE, "missing", payload),
      /No queue bound/,
    )
    assert.equal(ch.listenerCount("return"), 0)
  },
)
