import type { Channel, NotificationInput } from "../notifications/index.js"

export type ConfigurationKind = Channel | "webhook"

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
 * Minimal message published to a delivery queue.
 */
export interface DeliveryMessage {
  schema_version: 2
  notification_id: string
  delivery_id: string
  notification_type: Channel
}

export interface DeliveryTask extends DeliveryMessage {
  application_id: string
  provider_config_id: string
  attempt_id: string
  attempt: number
  from?: NotificationInput["from"]
  recipient: NotificationInput["recipient"]
  template: TemplateSnapshot
  variables: Record<string, string>
  priority?: number
}

export interface DeliveryResult {
  delivery_id: string
  attempt_id: string
  accepted: number
  failed_tokens?: string[]
  error?: string
}
