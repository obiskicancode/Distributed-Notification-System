/**
 * Delivery channels supported by the notification system.
 */
export type Channel = "email" | "push"

/**
 * Validated notification accepted from an application.
 */
export interface NotificationInput {
  request_id: string
  notification_type: Channel
  recipient: { email?: string; push_tokens?: string[] }
  template_code: string
  template_version?: number
  variables: Record<string, string>
  priority?: number
}

/**
 * Lifecycle states of a notification.
 */
export type NotificationState =
  | "queued"
  | "processing"
  | "sent"
  | "partially_sent"
  | "failed"

/**
 * Public representation of a notification and its delivery progress.
 */
export interface NotificationRecord {
  notification_id: string
  application_id: string
  request_id: string
  notification_type: Channel
  status: NotificationState
  template_code: string
  template_version: number
  attempts: number
  accepted: number
  created_at: string
  updated_at: string
  error: string | null
}
