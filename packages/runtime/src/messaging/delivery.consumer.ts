import { isAxiosError } from "axios"
import type { ConfirmChannel, ConsumeMessage } from "amqplib"
import type {
  Channel,
  DeliveryMessage,
  DeliveryResult,
  DeliveryTask,
} from "@dns/contracts"
import { config } from "../config/index.js"
import { worker_api } from "../service-clients/gateway.js"
import logger from "../logging/logger.js"
import {
  assert_notification_queues,
  get_rabbitmq_channel,
  publish_confirmed,
} from "./rabbitmq.js"
/**
 * Alias for the task shape consumed by delivery workers.
 */
export type NotificationMessage = DeliveryTask

/**
 * Raised when a queue message does not match the expected delivery schema.
 */
export class MalformedNotificationError extends Error {}

/**
 * Parses and validates a delivery queue message.
 *
 * @throws {MalformedNotificationError} When the message is invalid.
 */
function parse_message(
  msg: ConsumeMessage,
  type: Channel,
): DeliveryMessage & { completion?: DeliveryResult } {
  const data = JSON.parse(msg.content.toString()) as DeliveryMessage & {
    completion?: DeliveryResult
  }
  if (
    !data ||
    data.schema_version !== 2 ||
    data.notification_type !== type ||
    ![data.notification_id, data.delivery_id].every(
      value => typeof value === "string" && /^[0-9a-f-]{36}$/.test(value),
    )
  )
    throw new MalformedNotificationError("Invalid notification message")
  return data
}
/**
 * Claims, delivers, and acknowledges a single notification message.
 *
 * Transient coordination failures are republished to the retry queue instead
 * of being discarded; malformed or permanently rejected work is dead-lettered.
 *
 * @param ch - Confirmed channel the message arrived on.
 * @param msg - Raw queue message.
 * @param type - Delivery channel being processed.
 * @param deliver - Channel-specific provider submission function.
 */
export async function process_notification(
  ch: ConfirmChannel,
  msg: ConsumeMessage,
  type: Channel,
  deliver: (
    task: DeliveryTask,
  ) => Promise<Omit<DeliveryResult, "delivery_id" | "attempt_id">>,
): Promise<void> {
  let data: DeliveryMessage & { completion?: DeliveryResult }
  try {
    data = parse_message(msg, type)
  } catch {
    ch.nack(msg, false, false)
    return
  }
  const retry = async () => {
    await publish_confirmed(
      ch,
      config.NOTIFICATION_EXCHANGE,
      `${type}.wait`,
      Buffer.from(JSON.stringify(data)),
      { ...msg.properties, headers: { ...msg.properties.headers } },
    )
    ch.ack(msg)
  }
  try {
    if (!data.completion) {
      const claimed = await worker_api<
        { state: "done" | "busy" } | { state: "claimed"; task: DeliveryTask }
      >(`/notifications/${data.notification_id}/claim`, {
        notification_type: type,
        delivery_id: data.delivery_id,
      })
      if (claimed.state === "done") {
        ch.ack(msg)
        return
      }
      if (claimed.state === "busy") {
        await retry()
        return
      }
      if (claimed.state !== "claimed") throw new Error("Invalid claim response")
      let result: Omit<DeliveryResult, "delivery_id" | "attempt_id">
      try {
        result = await deliver(claimed.task)
      } catch {
        result = {
          accepted: 0,
          error: `${type} provider submission failed`,
          ...(type === "push"
            ? { failed_tokens: claimed.task.recipient.push_tokens }
            : {}),
        }
      }
      data.completion = {
        ...result,
        delivery_id: data.delivery_id,
        attempt_id: claimed.task.attempt_id,
      }
    }
    const result = await worker_api<{ retry: boolean }>(
      `/notifications/${data.notification_id}/result`,
      data.completion,
    )
    if (result.retry) {
      delete data.completion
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
    logger.warn(
      { notification_id: data.notification_id },
      "Delivery coordination unavailable; retrying without discarding work",
    )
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
/**
 * Starts consuming notification messages for a delivery channel.
 *
 * @param type - Delivery channel to consume.
 * @param deliver - Channel-specific provider submission function.
 */
export async function consume_notifications(
  type: Channel,
  deliver: (
    task: DeliveryTask,
  ) => Promise<Omit<DeliveryResult, "delivery_id" | "attempt_id">>,
): Promise<void> {
  const ch = await get_rabbitmq_channel(config.RABBITMQ_CONNECTION_URL)
  await assert_notification_queues(ch)
  await ch.prefetch(10)
  await ch.consume(`${type}.queue`, msg => {
    if (msg)
      void process_notification(ch, msg, type, deliver).catch(() =>
        logger.error("Notification consumer failed"),
      )
  })
}
