import type { WebhookConfiguration, WebhookEvent } from "@dns/contracts"
import { config } from "@dns/runtime/config"
import { send_webhook } from "../providers/webhook-http.provider.js"
import logger from "@dns/runtime/logging/logger"
import {
  assert_notification_queues,
  get_rabbitmq_channel,
  publish_confirmed,
} from "@dns/runtime/messaging/rabbitmq"
import { worker_api } from "@dns/runtime/service-clients/gateway"
import type { ConsumeMessage } from "amqplib"
import { isAxiosError } from "axios"
/**
 * Entry point for the webhook delivery worker.
 *
 * It consumes webhook events, posts signed HTTP requests, reports outcomes to
 * the gateway, retries failures, serves a health endpoint, and registers with
 * Consul.
 */
export async function consume_webhooks() {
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
}
