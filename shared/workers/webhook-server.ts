import { isAxiosError } from "axios"
import { createServer } from "node:http"
import type { ConsumeMessage } from "amqplib"
import type {
  WebhookConfiguration,
  WebhookEvent,
} from "../application/contracts.js"
import { send_webhook } from "../application/webhook.js"
import { config } from "../config/index.js"
import { worker_api } from "../helpers/worker_api.js"
import { require_internal_secret } from "../utils/internal-auth.js"
import {
  register_consul_service,
  deregister_consul_service,
} from "../utils/consul.js"
import {
  assert_notification_queues,
  close_rabbitmq_connection,
  get_rabbitmq_channel,
  publish_confirmed,
} from "../utils/rabbitmq.js"
import logger from "../utils/logger.js"
import { setup_graceful_shutdown } from "../utils/graceful-shutdown.js"
/**
 * Entry point for the webhook delivery worker.
 *
 * It consumes webhook events, posts signed HTTP requests, reports outcomes to
 * the gateway, retries failures, serves a health endpoint, and registers with
 * Consul.
 */
async function start() {
  require_internal_secret()
  const ch = await get_rabbitmq_channel(config.RABBITMQ_CONNECTION_URL)
  await assert_notification_queues(ch)
  await ch.prefetch(10)
  await ch.consume("webhook.queue", msg => {
    if (msg)
      void process_message(msg).catch(() =>
        logger.error("Webhook consumer failed"),
      )
  })
  /**
   * Processes one webhook event, retrying transient failures and
   * dead-lettering malformed or permanently rejected work.
   */
  async function process_message(msg: ConsumeMessage) {
    let data: {
      schema_version: number
      event_id: string
      generation?: number
      completion?: { attempt: number; success: boolean; error?: string }
    }
    try {
      data = JSON.parse(msg.content.toString())
      if (
        data.schema_version !== 2 ||
        typeof data.event_id !== "string" ||
        !/^[0-9a-f-]{36}$/.test(data.event_id)
      )
        throw new Error("Invalid event")
    } catch {
      ch.nack(msg, false, false)
      return
    }
    const retry = async () => {
      await publish_confirmed(
        ch,
        config.NOTIFICATION_EXCHANGE,
        "webhook.wait",
        Buffer.from(JSON.stringify(data)),
        {
          ...msg.properties,
          headers: {
            ...msg.properties.headers,
            "x-webhook-attempt":
              data.completion?.attempt ??
              Number(msg.properties.headers?.["x-webhook-attempt"] ?? 0),
          },
        },
      )
      ch.ack(msg)
    }
    try {
      const job = await worker_api<{
        status: string
        application_id: string
        config_id: string
        event: WebhookEvent
        generation: number
      }>(`/webhooks/${data.event_id}`)
      if (
        job.status !== "pending" ||
        (data.generation ?? 1) !== job.generation
      ) {
        ch.ack(msg)
        return
      }
      if (!data.completion) {
        const attempt =
          Number(msg.properties.headers?.["x-webhook-attempt"] ?? 0) + 1
        try {
          const settings = await worker_api<WebhookConfiguration>(
            `/applications/${job.application_id}/configurations/webhook/${job.config_id}`,
          )
          await send_webhook(settings, job.event)
          data.completion = { attempt, success: true }
        } catch {
          data.completion = {
            attempt,
            success: false,
            error: "Webhook endpoint did not acknowledge the event",
          }
        }
      }
      await worker_api(`/webhooks/${data.event_id}/result`, {
        ...data.completion,
        generation: data.generation ?? 1,
      })
      if (!data.completion.success && data.completion.attempt < 8) {
        const attempt = data.completion.attempt
        delete data.completion
        msg.properties.headers = {
          ...msg.properties.headers,
          "x-webhook-attempt": attempt,
        }
        await retry()
      } else ch.ack(msg)
    } catch (error) {
      if (
        isAxiosError(error) &&
        [400, 404].includes(error.response?.status ?? 0)
      ) {
        ch.nack(msg, false, false)
        return
      }
      try {
        await retry()
      } catch {
        try {
          ch.nack(msg, false, true)
        } catch {
          /* ignore: channel closed, unacknowledged work is requeued */
        }
      }
    }
  }
  const port = Number(process.env.WEBHOOK_SERVICE_PORT ?? 3005)
  const server = createServer((request, response) => {
    response.setHeader("Content-Type", "application/json")
    if (request.url !== "/health") {
      response.writeHead(404)
      response.end('{"success":false}')
      return
    }
    response.end(JSON.stringify({ success: true, uptime: process.uptime() }))
  })
  await new Promise<void>(resolve => server.listen(port, "0.0.0.0", resolve))
  const consul = {
    service_name: "webhook-service",
    service_port: port,
    consul_host: config.CONSUL_HOST,
    consul_port: config.CONSUL_PORT,
  }
  await register_consul_service(consul)
  setup_graceful_shutdown([
    { cleanup: () => deregister_consul_service(consul), timeout: 5000 },
    { cleanup: close_rabbitmq_connection, timeout: 5000 },
    {
      cleanup: () =>
        new Promise<void>((resolve, reject) =>
          server.close(error => (error ? reject(error) : resolve())),
        ),
      timeout: 5000,
    },
  ])
  logger.info("Webhook service started")
}
void start().catch(() => {
  logger.error("Failed to start webhook service")
  process.exit(1)
})
