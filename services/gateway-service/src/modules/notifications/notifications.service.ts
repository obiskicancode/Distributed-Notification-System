import { randomUUID } from "node:crypto"
import * as SYSTEM_MESSAGES from "@dns/shared/constants/system-message"
import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common"
import { RabbitMQProvider } from "../../providers/rabbitmq.provider"
import { RedisService } from "../../providers/redis.provider"
import { UserService } from "../user/user.service"
import { UpdateNotificationStatusDto } from "./dto/notification-status.dto"
import { CreateNotificationDto, NotificationType } from "./dto/notification.dto"

export interface NotificationResponse {
  success: boolean
  message: string
  data: Record<string, unknown>
}

export enum NotificationStatus {
  PENDING = "pending",
  DELIVERED = "delivered",
  FAILED = "failed",
}

interface NotificationRecord {
  request_id: string
  user_id: string
  delivery_id: string
  status: NotificationStatus
  notification_type: NotificationType
  priority?: number
  timestamp: string
  error?: string | null
}

@Injectable()
export class NotificationsService {
  readonly CACHE_TTL_MS = 24 * 60 * 60 * 1000

  constructor(
    private readonly cache: RedisService,
    private readonly rabbitmq: RabbitMQProvider,
    private readonly userService: UserService,
  ) {}

  async handle_notification(payload: CreateNotificationDto) {
    const {
      notification_type,
      template_code,
      variables,
      user_id,
      request_id,
      priority,
    } = payload
    const user = await this.userService.get_user(user_id)
    const pref_key =
      notification_type === NotificationType.EMAIL
        ? "email_notification_enabled"
        : "push_notification_enabled"
    if (!user.preferences?.[pref_key]) {
      return {
        success: true,
        message: `${notification_type} ${SYSTEM_MESSAGES.NOTIFICATIONS_DISABLED}`,
        data: { request_id, notification_type, priority },
      }
    }

    const key = this.notification_key(user_id, notification_type, request_id)
    const record: NotificationRecord = {
      request_id,
      user_id,
      notification_type,
      priority,
      delivery_id: randomUUID(),
      status: NotificationStatus.PENDING,
      timestamp: new Date().toISOString(),
    }
    // SET NX is shared by all gateway replicas; only its winner may publish.
    if (!(await this.cache.reserve(key, record, this.CACHE_TTL_MS))) {
      const existing = await this.cache.get<NotificationRecord>(key)
      if (!existing)
        throw new ConflictException(
          "Notification reservation changed; retry the request",
        )
      return {
        success: true,
        message:
          existing.status === NotificationStatus.FAILED
            ? SYSTEM_MESSAGES.NOTIFICATION_PREVIOUSLY_FAILED
            : SYSTEM_MESSAGES.NOTIFICATION_ALREADY_PROCESSED,
        data: this.public_record(existing),
      }
    }

    try {
      await this.rabbitmq.publish({
        routingKey: notification_type,
        data: {
          ...record,
          email: user.email,
          template_code,
          variables,
          push_tokens: user.push_tokens,
        },
        options: { priority },
      })
    } catch {
      // A rejected publication must not leave a pending record blocking retries.
      await this.cache.release(key, record.delivery_id)
      throw new ServiceUnavailableException(
        SYSTEM_MESSAGES.QUEUE_PUBLISH_FAILED,
      )
    }
    return {
      success: true,
      message: `${notification_type} ${SYSTEM_MESSAGES.NOTIFICATION_QUEUED}`,
      data: { request_id, notification_type, priority },
    }
  }

  async update_status(
    notification_type: NotificationType,
    body: UpdateNotificationStatusDto,
  ): Promise<NotificationResponse> {
    const { request_id, user_id, delivery_id, status, timestamp, error } = body
    const key = this.notification_key(user_id, notification_type, request_id)
    const updated = await this.cache.update_status(
      key,
      delivery_id,
      {
        status,
        error: error || null,
        timestamp: timestamp || new Date().toISOString(),
      },
      this.CACHE_TTL_MS,
    )
    if (!updated)
      throw new NotFoundException(SYSTEM_MESSAGES.NOTIFICATION_NOT_FOUND)
    return {
      success: true,
      message: `${notification_type} ${SYSTEM_MESSAGES.NOTIFICATION_STATUS_UPDATED}`,
      data: { request_id, status },
    }
  }

  async get_status(
    request_id: string,
    user_id: string,
    notification_type: NotificationType,
  ): Promise<NotificationResponse> {
    const data = await this.cache.get<NotificationRecord>(
      this.notification_key(user_id, notification_type, request_id),
    )
    if (!data)
      throw new NotFoundException(SYSTEM_MESSAGES.NOTIFICATION_NOT_FOUND)
    return {
      success: true,
      message: SYSTEM_MESSAGES.NOTIFICATION_RETRIEVED,
      data: this.public_record(data),
    }
  }

  private public_record(record: NotificationRecord): Record<string, unknown> {
    const { delivery_id: _delivery_id, ...data } = record
    return data
  }

  private notification_key(
    user_id: string,
    type: NotificationType,
    id: string,
  ) {
    return `notification:${user_id}:${type}:${encodeURIComponent(id)}`
  }
}
