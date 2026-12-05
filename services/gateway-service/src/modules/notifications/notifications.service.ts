import {
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common"
import { payload_hash } from "@dns/shared/application/crypto"
import { StoreError } from "@dns/shared/application/store"
import type {
  Application,
  DeliveryMessage,
  NotificationInput,
} from "@dns/shared/application/contracts"
import { fetch_template } from "@dns/shared/helpers/fetch_template"
import logger from "@dns/shared/utils/logger"
import { ApplicationStore } from "../applications/application.service"
import { RabbitMQProvider } from "../../providers/rabbitmq.provider"
import { CreateNotificationDto, NotificationType } from "./dto/notification.dto"

/**
 * Accepts notifications, resolves and pins their template and provider
 * configuration, and drains the transactional outbox to RabbitMQ.
 */
@Injectable()
export class NotificationsService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private timer?: NodeJS.Timeout
  private publishing?: Promise<void>
  private stopping = false
  constructor(
    private readonly store: ApplicationStore,
    private readonly rabbitmq: RabbitMQProvider,
  ) {}
  /**
   * Validates and durably accepts a notification for asynchronous delivery.
   *
   * Repeated request IDs with identical data return the existing record;
   * reused IDs with different data are rejected.
   */
  async handle_notification(
    application: Application,
    input: CreateNotificationDto,
  ) {
    const recipient = input.recipient
    if (
      input.notification_type === NotificationType.EMAIL
        ? !recipient.email || recipient.push_tokens !== undefined
        : !recipient.push_tokens?.length || recipient.email !== undefined
    )
      throw new StoreError(
        400,
        "Supply only the destination for the selected notification type",
      )
    if (
      !Object.values(input.variables).every(value => typeof value === "string")
    )
      throw new StoreError(400, "Template variables must be strings")
    const fingerprint = payload_hash(input)
    const existing = await this.store.existing(
      application.id,
      input as NotificationInput,
      fingerprint,
    )
    if (existing)
      return {
        success: true,
        message: "Notification already accepted",
        data: existing,
      }
    const config = await this.store.configuration_id(
      application.id,
      input.notification_type,
    )
    const template = await fetch_template(
      input.template_code,
      application.id,
      input.notification_type,
      input.template_version,
    )
    const record = await this.store.enqueue(
      application.id,
      input as NotificationInput,
      fingerprint,
      template,
      config,
    )
    return {
      success: true,
      message: "Notification accepted for asynchronous delivery",
      data: record,
    }
  }
  /**
   * Returns a notification's status scoped to its owning application.
   */
  async get_status(id: string, application_id: string) {
    return {
      success: true,
      data: await this.store.get_notification(id, application_id),
    }
  }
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
