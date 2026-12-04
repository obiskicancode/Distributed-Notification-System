import type { ConfirmChannel, ConsumeMessage } from "amqplib"
import { config } from "../config/index.js"
import update_notification_status from "../helpers/update_notification_status.js"
import logger from "./logger.js"
import {
  assert_notification_queues,
  get_rabbitmq_channel,
  publish_confirmed,
} from "./rabbitmq.js"

export interface NotificationMessage {
  request_id: string
  user_id: string
  delivery_id: string
  notification_type: "email" | "push"
  template_code: string
  variables?: Record<string, string>
  priority?: number
  email?: string
  push_tokens?: string[]
}

export class MalformedNotificationError extends Error {}

function parse_message(
  msg: ConsumeMessage,
  type: "email" | "push",
): NotificationMessage {
  const data = JSON.parse(msg.content.toString()) as NotificationMessage | null
  if (
    !data ||
    typeof data !== "object" ||
    ![
      data.request_id,
      data.user_id,
      data.delivery_id,
      data.template_code,
    ].every(value => typeof value === "string" && value.length > 0) ||
    data.notification_type !== type ||
    (type === "email" && (typeof data.email !== "string" || !data.email)) ||
    (type === "push" &&
      (!Array.isArray(data.push_tokens) ||
        !data.push_tokens.length ||
        !data.push_tokens.every(
          token => typeof token === "string" && token.length > 0,
        )))
  ) {
    throw new MalformedNotificationError("Invalid notification message")
  }
  return data
}

export async function process_notification(
  ch: ConfirmChannel,
  msg: ConsumeMessage,
  type: "email" | "push",
  deliver: (data: NotificationMessage) => Promise<void>,
): Promise<void> {
  let data: NotificationMessage
  try {
    data = parse_message(msg, type)
  } catch (error) {
    logger.error(
      error,
      "Malformed notification; rejecting to dead letter queue",
    )
    ch.nack(msg, false, false)
    return
  }
  const headers = { ...msg.properties.headers }
  const retries = Number(headers["x-retry-count"] ?? 0)
  let completed = headers["x-delivery-status"] as
    | "delivered"
    | "failed"
    | undefined
  let delivery_error = headers["x-delivery-error"] as string | undefined

  const retry = async () => {
    await publish_confirmed(
      ch,
      config.NOTIFICATION_EXCHANGE,
      `${type}.wait`,
      Buffer.from(JSON.stringify(data)),
      {
        ...msg.properties,
        headers,
        priority: data.priority,
      },
    )
    ch.ack(msg)
  }

  try {
    if (!completed) {
      try {
        await deliver(data)
        completed = "delivered"
      } catch (error) {
        delivery_error = error instanceof Error ? error.message : String(error)
        if (retries < config.NOTIFICATION_MAX_RETRIES) {
          headers["x-retry-count"] = retries + 1
          await retry()
          return
        }
        completed = "failed"
      }
    }
    // Preserve completion across status-service outages so deliveries aren't repeated.
    headers["x-delivery-status"] = completed
    if (delivery_error) headers["x-delivery-error"] = delivery_error
    try {
      await update_notification_status({
        notification_type: type,
        request_id: data.request_id,
        user_id: data.user_id,
        delivery_id: data.delivery_id,
        status: completed,
        error: delivery_error,
      })
    } catch (error) {
      logger.error(error, "Status update failed; retrying status only")
      await retry()
      return
    }
    if (completed === "failed") ch.nack(msg, false, false)
    else ch.ack(msg)
  } catch (error) {
    logger.error(error, "Retry publication failed; retaining original message")
    // If the channel has closed, RabbitMQ requeues the unacknowledged original.
    try {
      ch.nack(msg, false, true)
    } catch {
      /* Channel already closed. */
    }
  }
}

export async function consume_notifications(
  type: "email" | "push",
  deliver: (data: NotificationMessage) => Promise<void>,
): Promise<void> {
  const ch = await get_rabbitmq_channel(config.RABBITMQ_CONNECTION_URL)
  await assert_notification_queues(ch)
  await ch.prefetch(10)
  await ch.consume(`${type}.queue`, msg => {
    if (msg)
      void process_notification(ch, msg, type, deliver).catch(error =>
        logger.error(error, "Notification consumer failed"),
      )
  })
}
