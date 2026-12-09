import { Injectable } from "@nestjs/common"
import { randomUUID } from "node:crypto"
import type { PoolClient } from "pg"
import { Database } from "../../infrastructure/database/database"
import { json } from "../../infrastructure/database/records"
import type { Row } from "../../infrastructure/database/row"
@Injectable()
export class OutboxRepository {
  constructor(private readonly database: Database) {}

  /**
   * Inserts a message into the transactional outbox.
   */
  async insert(c: PoolClient, kind: string, message: unknown) {
    await c.query(
      "INSERT INTO notification_outbox (id,kind,message) VALUES ($1,$2,$3)",
      [randomUUID(), kind, JSON.stringify(message)],
    )
  }

  /**
   * Leases a batch of unpublished outbox messages.
   */
  async claim_outbox() {
    return this.database.transaction(async c => {
      const { rows } = await c.query<Row>(
        "SELECT id,kind,message FROM notification_outbox WHERE published_at IS NULL AND (lease_until IS NULL OR lease_until<CURRENT_TIMESTAMP(3)) ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED",
      )
      const token = randomUUID()
      for (const row of rows)
        await c.query(
          "UPDATE notification_outbox SET lease_token=$1,lease_until=(CURRENT_TIMESTAMP(3) + INTERVAL '60 seconds') WHERE id=$2",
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
    await this.database.pool.query(
      "UPDATE notification_outbox SET published_at=CURRENT_TIMESTAMP(3),lease_until=NULL WHERE id=$1 AND lease_token=$2",
      [id, token],
    )
  }

  /**
   * Releases an outbox lease so the message can be retried.
   */
  async release_outbox(id: string, token: string) {
    await this.database.pool.query(
      "UPDATE notification_outbox SET lease_until=NULL WHERE id=$1 AND lease_token=$2",
      [id, token],
    )
  }
}
