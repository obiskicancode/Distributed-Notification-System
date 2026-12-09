import { config } from "@dns/runtime/config"
import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import { createServer } from "node:http"
import { webhook_signature, webhook_target } from "@dns/runtime/http/webhook"
import { send_webhook } from "../../src/providers/webhook-http.provider.ts"

test("webhooks sign the exact raw body and block private targets by default", async () => {
  config.NODE_ENV = "test"
  config.WEBHOOK_ALLOW_PRIVATE = false
  await assert.rejects(webhook_target("http://127.0.0.1:1234/hook"))
  await assert.rejects(webhook_target("https://127.0.0.1:1234/hook"))
  const secret = "x".repeat(32),
    event = {
      id: randomUUID(),
      type: "notification.sent",
      created_at: new Date().toISOString(),
      data: { notification_id: randomUUID() },
    }
  let received
  const server = createServer(async (request, response) => {
    let body = ""
    for await (const chunk of request) body += chunk.toString()
    received = { body, headers: request.headers }
    response.writeHead(204)
    response.end()
  })
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve))
  try {
    config.WEBHOOK_ALLOW_PRIVATE = true
    config.NODE_ENV = "production"
    await assert.rejects(webhook_target("http://127.0.0.1:1234/hook"))
    await assert.rejects(webhook_target("https://127.0.0.1:1234/hook"))
    config.NODE_ENV = "test"
    await send_webhook(
      { url: `http://127.0.0.1:${server.address().port}/hook`, secret },
      event,
    )
    assert.equal(received.headers["x-notification-event-id"], event.id)
    assert.equal(
      received.headers["x-notification-signature"],
      `v1=${webhook_signature(secret, received.headers["x-notification-timestamp"], received.body)}`,
    )
    assert.deepEqual(JSON.parse(received.body), event)
  } finally {
    await new Promise(resolve => server.close(resolve))
    config.WEBHOOK_ALLOW_PRIVATE = false
  }
})
