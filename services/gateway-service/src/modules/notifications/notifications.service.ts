import { Injectable } from "@nestjs/common"
import { payload_hash } from "../../common/security/crypto"
import { StoreError } from "../../common/errors/store-error"
import type { Application, NotificationInput } from "@dns/contracts"
import { fetch_template } from "@dns/runtime/service-clients/templates"
import { NotificationsRepository } from "./notifications.repository"
import { ProviderConfigurationsRepository } from "../provider-configurations/provider-configurations.repository"
import { CreateNotificationDto, NotificationType } from "./dto/notification.dto"
@Injectable()
export class NotificationsService {
  constructor(
    private readonly store: NotificationsRepository,
    private readonly configurations: ProviderConfigurationsRepository,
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
      input.notification_type === NotificationType.PUSH &&
      input.from !== undefined
    )
      throw new StoreError(
        400,
        "from is only supported for email notifications",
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
    if (input.notification_type === NotificationType.EMAIL && !input.from)
      throw new StoreError(400, "from is required for email notifications")
    const config = await this.configurations.configuration_id(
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

  async get_status(id: string, application_id: string) {
    return {
      success: true,
      data: await this.store.get_notification(id, application_id),
    }
  }
}
