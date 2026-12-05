import type { Row } from "./row"
import type { NotificationRecord } from "@dns/contracts"
export const json = <T>(value: string | T): T =>
  typeof value === "string" ? (JSON.parse(value) as T) : value
export const terminal = (status: string) =>
  ["sent", "failed", "partially_sent"].includes(status)
export const record = (row: Row): NotificationRecord => ({
  notification_id: row.id,
  application_id: row.application_id,
  request_id: row.request_id,
  notification_type: row.channel,
  status: row.status as NotificationRecord["status"],
  template_code: row.template_code,
  template_version: row.template_version,
  attempts: row.attempts,
  accepted: row.accepted,
  created_at: new Date(row.created_at).toISOString(),
  updated_at: new Date(row.updated_at).toISOString(),
  error: row.error,
})
