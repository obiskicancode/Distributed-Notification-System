import { config } from "@dns/runtime/config"
import * as ERROR_CODES from "@dns/runtime/http/constants/error-codes"
import * as STATUS_CODES from "@dns/runtime/http/constants/status-codes"
import * as SYSTEM_MESSAGES from "@dns/runtime/http/constants/system-message"
import logger from "@dns/runtime/logging/logger"
import {
  close_rabbitmq_connection,
  get_rabbitmq_channel,
  assert_notification_queues,
  publish_confirmed,
} from "@dns/runtime/messaging/rabbitmq"
import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common"
import * as amqp from "amqplib"
import { CustomException } from "../../common/exceptions/custom/custom-exceptions"

/**
 * Options for publishing a gateway message.
 */
interface IPublish<T> {
  exchange?: string
  options: amqp.Options.Publish
  routingKey: string
  data: T
}

/**
 * Owns the gateway's RabbitMQ connection and publishes confirmed messages.
 */
@Injectable()
export class RabbitMQProvider implements OnModuleInit, OnModuleDestroy {
  public channel: amqp.ConfirmChannel

  async onModuleInit() {
    try {
      this.channel = await get_rabbitmq_channel(config.RABBITMQ_CONNECTION_URL)
      await assert_notification_queues(this.channel)
    } catch (error) {
      logger.error(error, "❌ Fatal: Could not connect to RabbitMQ")
      throw new CustomException({
        message: SYSTEM_MESSAGES.SERVICE_UNAVAILABLE,
        status_code: STATUS_CODES.SERVICE_UNAVAILABLE,
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        details: "Could not connect to RabbitMQ",
        is_operational: false,
      })
    }
  }

  async onModuleDestroy() {
    await close_rabbitmq_connection()
  }

  /**
   * Publishes a message to the notification exchange and waits for broker
   * confirmation.
   */
  async publish<T>({
    routingKey: routing_key,
    options,
    data,
  }: IPublish<T>): Promise<void> {
    const channel = await get_rabbitmq_channel(config.RABBITMQ_CONNECTION_URL)
    await assert_notification_queues(channel)
    await publish_confirmed(
      channel,
      config.NOTIFICATION_EXCHANGE,
      routing_key,
      Buffer.from(JSON.stringify(data)),
      options,
    )
  }
}
