import type { NotificationRecord, WebhookEvent } from "@dns/contracts"
import { Injectable } from "@nestjs/common"
import type { PoolClient } from "pg"
import { randomUUID } from "node:crypto"
import { StoreError } from "../../common/errors/store-error"
import { Database } from "../../infrastructure/database/database"
import { pagination } from "../../infrastructure/database/pagination"
import { json } from "../../infrastructure/database/records"
import type { Row } from "../../infrastructure/database/row"
import { OutboxRepository } from "../outbox/outbox.repository"

@Injectable()
export class WebhooksRepository {
  constructor(
    private readonly database: Database,
    private readonly outbox: OutboxRepository,
  ) {}

  /**
   * Returns a paginated list of webhook delivery outcomes.
   */
  async webhook_page(application_id: string, limit = 25, offset = 0) {
    pagination(limit, offset)
    const { rows } = await this.database.pool.query<Row>(
      "SELECT id,notification_id,config_id,status,attempts,error,generation,created_at,updated_at FROM webhook_deliveries WHERE application_id=$1 ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3",
      [application_id, limit, offset],
    )
    const { rows: count } = await this.database.pool.query<Row>(
      "SELECT COUNT(*)::integer AS total FROM webhook_deliveries WHERE application_id=$1",
      [application_id],
    )
    return {
      items: rows.map(row => ({
        id: row.id,
        notification_id: row.notification_id,
        config_id: row.config_id,
        status: row.status,
        attempts: row.attempts,
        error: row.error,
        generation: row.generation,
        created_at: row.created_at,
        updated_at: row.updated_at,
      })),
      pagination: { limit, offset, total: count[0].total },
    }
  }

  /**
   * Loads a webhook delivery together with its signed event payload.
   */
  async webhook_details(application_id: string, id: string) {
    const { rows } = await this.database.pool.query<Row>(
      "SELECT id,notification_id,config_id,status,attempts,error,generation,event,created_at,updated_at FROM webhook_deliveries WHERE application_id=$1 AND id=$2",
      [application_id, id],
    )
    if (!rows.length) throw new StoreError(404, "Webhook delivery not found")
    const row = rows[0]
    return {
      id: row.id,
      notification_id: row.notification_id,
      config_id: row.config_id,
      status: row.status,
      attempts: row.attempts,
      error: row.error,
      generation: row.generation,
      event: json<WebhookEvent>(row.event),
      created_at: row.created_at,
      updated_at: row.updated_at,
    }
  }

  /**
   * Requeues a failed webhook delivery with a new generation.
   */
  async retry_webhook(application_id: string, id: string) {
    return this.database.transaction(async c => {
      const { rows } = await c.query<Row>(
        "SELECT generation,status FROM webhook_deliveries WHERE id=$1 AND application_id=$2 FOR UPDATE",
        [id, application_id],
      )
      if (!rows.length) throw new StoreError(404, "Webhook delivery not found")
      if (rows[0].status !== "failed")
        throw new StoreError(
          409,
          "Only failed webhook deliveries can be retried",
        )
      const generation = rows[0].generation + 1
      await c.query(
        "UPDATE webhook_deliveries SET status='pending',attempts=0,error=NULL,generation=$1 WHERE id=$2 AND application_id=$3",
        [generation, id, application_id],
      )
      await this.outbox.insert(c, "webhook", {
        schema_version: 2,
        event_id: id,
        generation,
      })
      return { event_id: id, status: "pending", generation }
    })
  }

  /**
   * Loads the worker-facing view of a webhook delivery.
   */
  async webhook(id: string) {
    const { rows } = await this.database.pool.query<Row>(
      "SELECT * FROM webhook_deliveries WHERE id=$1",
      [id],
    )
    if (!rows.length) throw new StoreError(404, "Webhook event not found")
    const row = rows[0]
    return {
      id,
      application_id: row.application_id,
      config_id: row.config_id,
      status: row.status,
      event: json<WebhookEvent>(row.event),
      generation: row.generation,
    }
  }

  /**
   * Records a webhook attempt, failing the delivery after eight attempts.
   */
  async webhook_result(
    id: string,
    attempt: number,
    success: boolean,
    error?: string,
    generation = 1,
  ) {
    await this.database.pool.query(
      "UPDATE webhook_deliveries SET attempts=GREATEST(attempts,$1),status=CASE WHEN $2::boolean THEN 'sent' WHEN $3::integer >= 8 THEN 'failed' ELSE 'pending' END,error=$4 WHERE id=$5 AND generation=$6 AND status='pending'",
      [attempt, success, attempt, error?.slice(0, 500) ?? null, id, generation],
    )
  }
  async create_for_notification(
    c: PoolClient,
    notification: NotificationRecord,
  ) {
    const { rows: configs } = await c.query<Row>(
      "SELECT id FROM application_configurations WHERE application_id=$1 AND kind='webhook' AND active=TRUE",
      [notification.application_id],
    )
    if (configs.length) {
      const event_id = randomUUID()
      const event: WebhookEvent = {
        id: event_id,
        type: `notification.${notification.status}` as WebhookEvent["type"],
        created_at: new Date().toISOString(),
        data: notification,
      }
      await c.query(
        "INSERT INTO webhook_deliveries (id,application_id,notification_id,config_id,event) VALUES ($1,$2,$3,$4,$5)",
        [
          event_id,
          notification.application_id,
          notification.notification_id,
          configs[0].id,
          JSON.stringify(event),
        ],
      )
      await this.outbox.insert(c, "webhook", { schema_version: 2, event_id })
    }
  }
}
