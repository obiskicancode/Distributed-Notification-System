import { Injectable } from "@nestjs/common"
import { Database } from "../../infrastructure/database/database"
import type { Row } from "../../infrastructure/database/row"
import { json } from "../../infrastructure/database/records"
import type { PoolConnection } from "mysql2/promise"
import { randomUUID } from "node:crypto"
@Injectable()
export class OutboxRepository {
  constructor(private readonly database: Database) {}

  /**
   * Inserts a message into the transactional outbox.
   */
  async insert(c: PoolConnection, kind: string, message: unknown) {
    await c.execute(
      "INSERT INTO notification_outbox (id,kind,message) VALUES (?,?,?)",
      [randomUUID(), kind, JSON.stringify(message)],
    )
  }

  /**
   * Leases a batch of unpublished outbox messages.
   */
  async claim_outbox() {
    return this.database.transaction(async c => {
      const [rows] = await c.query<Row[]>(
        "SELECT id,kind,message FROM notification_outbox WHERE published_at IS NULL AND (lease_until IS NULL OR lease_until<UTC_TIMESTAMP(3)) ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED",
      )
      const token = randomUUID()
      for (const row of rows)
        await c.execute(
          "UPDATE notification_outbox SET lease_token=?,lease_until=DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 60 SECOND) WHERE id=?",
          [token, row.id],
        )
      return rows.map(row => ({
        id: row.id,
        kind: row.kind,
        message: json<Record<string, unknown>>(row.message),
        token,
      }))
    })
  }

  /**
   * Marks a leased outbox message as published.
   */
  async mark_published(id: string, token: string) {
    await this.database.pool.execute(
      "UPDATE notification_outbox SET published_at=UTC_TIMESTAMP(3),lease_until=NULL WHERE id=? AND lease_token=?",
      [id, token],
    )
  }

  /**
   * Releases an outbox lease so the message can be retried.
   */
  async release_outbox(id: string, token: string) {
    await this.database.pool.execute(
      "UPDATE notification_outbox SET lease_until=NULL WHERE id=? AND lease_token=?",
      [id, token],
    )
  }
}
