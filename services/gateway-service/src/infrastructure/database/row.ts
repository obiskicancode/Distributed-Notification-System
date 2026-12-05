import type { KeyRole, NotificationRecord, WebhookEvent } from "@dns/contracts"
import type { RowDataPacket } from "mysql2/promise"

export interface Row extends RowDataPacket {
  id: string
  application_id: string
  name: string
  rate_limit: number
  secret_hash: string
  ciphertext: string
  request_id: string
  channel: NotificationRecord["notification_type"]
  payload_hash: string
  delivery_id: string
  provider_config_id: string
  template_code: string
  template_version: number
  status: string
  payload: string
  attempts: number
  accepted: number
  attempt_id: string | null
  lease_until: Date | null
  created_at: Date
  updated_at: Date
  error: string | null
  kind: string
  message: string | Record<string, unknown>
  event: string | WebhookEvent
  config_id: string
  acquired: number
  role: KeyRole
  key_id: string
  generation: number
  notification_id: string
  total: number
  enabled: number
  active: number
  revoked_at: Date | null
}
