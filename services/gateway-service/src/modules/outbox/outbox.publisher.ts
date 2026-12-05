import {
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common"
import type { DeliveryMessage } from "@dns/contracts"
import logger from "@dns/runtime/logging/logger"
import { RabbitMQProvider } from "../../infrastructure/messaging/rabbitmq.provider"
import { OutboxRepository } from "./outbox.repository"
@Injectable()
export class OutboxPublisher
  implements OnApplicationBootstrap, OnModuleDestroy
{
  constructor(
    private readonly store: OutboxRepository,
    private readonly rabbitmq: RabbitMQProvider,
  ) {}

  private timer?: NodeJS.Timeout

  private publishing?: Promise<void>

  private stopping = false

  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      if (!this.publishing && !this.stopping)
        this.publishing = this.publish_pending()
          .catch(error =>
            logger.error(
              {
                message:
                  error instanceof Error ? error.message : "Outbox failure",
              },
              "Outbox publisher failed",
            ),
          )
          .finally(() => {
            this.publishing = undefined
          })
    }, 1000)
    this.timer.unref()
  }

  async onModuleDestroy() {
    this.stopping = true
    if (this.timer) clearInterval(this.timer)
    await this.publishing
  }

  /**
   * Publishes claimed outbox messages to RabbitMQ and marks them delivered.
   */
  async publish_pending() {
    const items = await this.store.claim_outbox()
    for (const item of items) {
      try {
        await this.rabbitmq.publish({
          routingKey:
            item.kind === "webhook"
              ? "webhook"
              : (item.message as unknown as DeliveryMessage).notification_type,
          data: item.message,
          options: {},
        })
        await this.store.mark_published(item.id, item.token)
      } catch (error) {
        await this.store.release_outbox(item.id, item.token)
        throw error
      }
    }
  }
}
