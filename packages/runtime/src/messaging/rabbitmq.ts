import { randomUUID } from "node:crypto"
import amqplib from "amqplib"
import type { ConfirmChannel, ConsumeMessage, Options } from "amqplib"
import { config } from "../config/index.js"
import logger from "../logging/logger.js"

let connection: amqplib.ChannelModel | null = null
let channel: ConfirmChannel | null = null
let connecting: Promise<ConfirmChannel> | null = null

/**
 * Returns a shared confirmed channel, connecting on first use.
 *
 * Concurrent callers share the in-flight connection attempt.
 *
 * @param connection_url - AMQP connection URL.
 */
export const get_rabbitmq_channel = (
  connection_url: string,
): Promise<ConfirmChannel> => {
  if (channel) return Promise.resolve(channel)
  if (connecting) return connecting
  connecting = (async () => {
    const conn = await amqplib.connect(connection_url)
    connection = conn
    conn.on("error", (error: Error) =>
      logger.error(error, "RabbitMQ connection error"),
    )
    conn.on("close", () => {
      if (connection === conn) {
        connection = null
        channel = null
      }
    })
    const ch = await conn.createConfirmChannel()
    ch.on("error", (error: Error) =>
      logger.error(error, "RabbitMQ channel error"),
    )
    ch.on("close", () => {
      if (channel === ch) channel = null
    })
    channel = ch
    return ch
  })().finally(() => {
    connecting = null
  })
  return connecting
}

/**
 * Publishes a persistent, mandatory message and waits for broker confirmation.
 *
 * Each publish installs its own confirmation and return handlers so concurrent
 * sends cannot observe one another's outcomes.
 *
 * @param ch - Confirmed channel to publish on.
 * @param exchange - Target exchange.
 * @param routing_key - Routing key for the message.
 * @param content - Serialized message body.
 * @param options - Additional publish options.
 * @returns A promise that resolves once the broker confirms the message.
 * @throws When the message is unroutable, the channel closes, or the
 * confirmation times out.
 */
export function publish_confirmed(
  ch: ConfirmChannel,
  exchange: string,
  routing_key: string,
  content: Buffer,
  options: Options.Publish = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    const messageId = randomUUID()
    let returned = false
    const onReturn = (message: ConsumeMessage) => {
      if (message.properties.messageId === messageId) returned = true
    }
    const cleanup = () => {
      clearTimeout(timer)
      ch.removeListener("return", onReturn)
      ch.removeListener("close", onClose)
    }
    const onClose = () => {
      cleanup()
      reject(new Error("RabbitMQ channel closed before confirmation"))
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error("RabbitMQ publish confirmation timed out"))
    }, 10000)
    ch.on("return", onReturn)
    ch.once("close", onClose)
    try {
      ch.publish(
        exchange,
        routing_key,
        content,
        { ...options, messageId, persistent: true, mandatory: true },
        error => {
          cleanup()
          if (error || returned)
            reject(
              error instanceof Error
                ? error
                : new Error(`No queue bound for ${routing_key}`),
            )
          else resolve()
        },
      )
    } catch (error) {
      cleanup()
      reject(error instanceof Error ? error : new Error(String(error)))
    }
  })
}

/**
 * Declares the notification exchange and the main, retry, and failed queues
 * for each delivery channel.
 *
 * @param ch - Confirmed channel used for declarations.
 */
export async function assert_notification_queues(
  ch: ConfirmChannel,
): Promise<void> {
  const exchange = config.NOTIFICATION_EXCHANGE
  await ch.assertExchange(exchange, "topic", {
    durable: true,
    autoDelete: false,
  })
  for (const key of [
    config.EMAIL_ROUTING_KEY,
    config.PUSH_ROUTING_KEY,
    "webhook",
  ]) {
    await ch.assertQueue(`${key}.queue`, {
      durable: true,
      deadLetterExchange: exchange,
      deadLetterRoutingKey: `${key}.failed`,
    })
    await ch.bindQueue(`${key}.queue`, exchange, key)
    await ch.assertQueue(`${key}.wait`, {
      durable: true,
      messageTtl: config.NOTIFICATION_RETRY_DELAY,
      deadLetterExchange: exchange,
      deadLetterRoutingKey: key,
    })
    await ch.bindQueue(`${key}.wait`, exchange, `${key}.wait`)
    await ch.assertQueue(`${key}.failed`, { durable: true })
    await ch.bindQueue(`${key}.failed`, exchange, `${key}.failed`)
  }
}

/**
 * Closes the shared channel and connection used during shutdown.
 */
export const close_rabbitmq_connection = async (): Promise<void> => {
  const ch = channel
  const conn = connection
  channel = null
  connection = null
  try {
    if (ch) await ch.close()
  } finally {
    if (conn) await conn.close()
  }
}
