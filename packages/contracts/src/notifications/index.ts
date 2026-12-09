export type Channel = "email" | "push"

/**
 * Validated notification accepted from an application.
 */
export interface NotificationInput {
  request_id: string
  notification_type: Channel
  from?: string
  recipient: { email?: string; push_tokens?: string[] }
  template_code: string
  template_version?: number
  variables: Record<string, string>
  priority?: number
}

export type NotificationState =
  | "queued"
  | "processing"
  | "sent"
  | "partially_sent"
  | "failed"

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
