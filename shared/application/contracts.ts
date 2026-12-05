/**
 * Delivery channels supported by the notification system.
 */
export type Channel = "email" | "push"

/**
 * Configuration kinds an application can store.
 */
export type ConfigurationKind = Channel | "webhook"

/**
 * Permission level attached to an application API key.
 */
export type KeyRole = "management" | "delivery"

/**
 * An authenticated application that submits notifications.
 */
export interface Application {
  id: string
  name: string
  rate_limit: number
  key_id?: string
  key_role?: KeyRole
}

/**
 * SMTP credentials pinned to an accepted email job.
 */
export interface EmailConfiguration {
  host: string
  port: number
  secure: boolean
  require_tls?: boolean
  user: string
  password: string
  from: string
}

/**
 * Firebase service account credentials pinned to an accepted push job.
 */
export interface PushConfiguration {
  project_id: string
  client_email: string
  private_key: string
}

/**
 * Signed webhook destination pinned to a notification event.
 */
export interface WebhookConfiguration {
  url: string
  secret: string
}

/**
 * Immutable template version captured when a notification is accepted.
 */
export interface TemplateSnapshot {
  id: string
  version: number
  name: string
  subject: string
  body: string
  image_url?: string | null
  action_url?: string | null
  metadata?: Record<string, string> | null
}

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
 * Minimal message published to a delivery queue.
 */
export interface DeliveryMessage {
  schema_version: 2
  notification_id: string
  delivery_id: string
  notification_type: Channel
}

/**
 * Complete delivery work item claimed by a worker.
 */
export interface DeliveryTask extends DeliveryMessage {
  application_id: string
  provider_config_id: string
  attempt_id: string
  attempt: number
  recipient: NotificationInput["recipient"]
  template: TemplateSnapshot
  variables: Record<string, string>
  priority?: number
}

/**
 * Outcome reported by a delivery worker for one attempt.
 */
export interface DeliveryResult {
  delivery_id: string
  attempt_id: string
  accepted: number
  failed_tokens?: string[]
  error?: string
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
