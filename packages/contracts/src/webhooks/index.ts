import type { NotificationRecord } from "../notifications/index.js"

/**
 * Signed event delivered to an application's webhook endpoint.
 */
export interface WebhookEvent {
  id: string
  type:
    | "notification.sent"
    | "notification.failed"
    | "notification.partially_sent"
  created_at: string
  data: NotificationRecord
}
