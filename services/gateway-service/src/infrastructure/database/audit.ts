import { randomUUID } from "node:crypto"
import type { Pool, PoolClient } from "pg"
export interface AuditActor {
  type: "operator" | "key" | "activation" | "system"
  id?: string
  request_id?: string
  ip?: string
}
export const system_actor: AuditActor = { type: "system" }
/** Explicit metadata only: credentials and request bodies never belong in audit storage. */
export async function audit(
  c: Pool | PoolClient,
  application_id: string | null,
  event: string,
  actor: AuditActor,
  subject_id?: string,
  metadata: Record<string, unknown> = {},
) {
  await c.query(
    `INSERT INTO credential_audit_events
    (id,application_id,event,actor_type,actor_id,subject_id,request_id,ip,metadata)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      randomUUID(),
      application_id,
      event,
      actor.type,
      actor.id ?? null,
      subject_id ?? null,
      actor.request_id?.slice(0, 128) ?? null,
      actor.ip?.slice(0, 64) ?? null,
      JSON.stringify(metadata),
    ],
  )
}
