import { Injectable } from "@nestjs/common"
import { Database } from "../../infrastructure/database/database"
import type { Row } from "../../infrastructure/database/row"
import { record, terminal } from "../../infrastructure/database/records"

import { StoreError } from "../../common/errors/store-error"
import { randomUUID } from "node:crypto"
import type {
  DeliveryMessage,
  DeliveryResult,
  DeliveryTask,
  NotificationInput,
  TemplateSnapshot,
} from "@dns/contracts"

import { seal, unseal } from "../../common/security/crypto"

import { pagination } from "../../infrastructure/database/pagination"
import { OutboxRepository } from "../outbox/outbox.repository"
import { WebhooksRepository } from "../webhooks/webhooks.repository"
@Injectable()
export class NotificationsRepository {
  constructor(
    private readonly database: Database,
    private readonly outbox: OutboxRepository,
    private readonly webhooks: WebhooksRepository,
  ) {}

  /**
   * Looks up an existing notification for idempotency.
   *
   * @returns The existing record, or `undefined` when the key is new.
   * @throws {StoreError} When the request ID was reused with different data.
   */
  async existing(
    application_id: string,
    input: NotificationInput,
    fingerprint: string,
  ) {
    const { rows } = await this.database.pool.query<Row>(
      "SELECT * FROM notifications WHERE application_id=$1 AND channel=$2 AND request_id=$3",
      [application_id, input.notification_type, input.request_id],
    )
    if (!rows.length) return undefined
    if (rows[0].payload_hash !== fingerprint)
      throw new StoreError(
        409,
        "request_id was already used with different notification data",
      )
    return record(rows[0])
  }

  /**
   * Persists a notification with its encrypted payload and an outbox entry.
   *
   * Duplicate request IDs resolve to the existing notification when the
   * payload matches.
   */
  async enqueue(
    application_id: string,
    input: NotificationInput,
    fingerprint: string,
    template: TemplateSnapshot,
    provider_config_id: string,
  ) {
    const id = randomUUID(),
      delivery_id = randomUUID()
    try {
      await this.database.transaction(async c => {
        const payload = seal(
          {
            recipient: input.recipient,
            template,
            variables: input.variables,
            priority: input.priority,
          },
          application_id,
        )
        await c.query(
          `INSERT INTO notifications (id,application_id,request_id,channel,payload_hash,delivery_id,provider_config_id,template_code,template_version,payload) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            id,
            application_id,
            input.request_id,
            input.notification_type,
            fingerprint,
            delivery_id,
            provider_config_id,
            input.template_code,
            template.version,
            payload,
          ],
        )
        await this.outbox.insert(c, "notification", {
          schema_version: 2,
          notification_id: id,
          delivery_id,
          notification_type: input.notification_type,
        })
      })
    } catch (error) {
      if ((error as { code?: string }).code !== "23505") throw error
      return (await this.existing(application_id, input, fingerprint))!
    }
    return await this.get_notification(id, application_id)
  }

  /**
   * Loads a notification scoped to its owning application.
   */
  async get_notification(id: string, application_id: string) {
    const { rows } = await this.database.pool.query<Row>(
      "SELECT * FROM notifications WHERE id=$1 AND application_id=$2",
      [id, application_id],
    )
    if (!rows.length) throw new StoreError(404, "Notification not found")
    return record(rows[0])
  }

  /**
   * Claims a delivery for processing or reports that it is done or busy.
   *
   * A successful claim returns the decrypted task and a 120-second lease.
   */
  async claim_delivery(
    message: DeliveryMessage,
  ): Promise<
    { state: "done" | "busy" } | { state: "claimed"; task: DeliveryTask }
  > {
    return this.database.transaction(async c => {
      const { rows } = await c.query<Row>(
        "SELECT * FROM notifications WHERE id=$1 AND delivery_id=$2 AND channel=$3 FOR UPDATE",
        [
          message.notification_id,
          message.delivery_id,
          message.notification_type,
        ],
      )
      if (!rows.length) throw new StoreError(404, "Notification not found")
      const row = rows[0]
      if (terminal(row.status)) return { state: "done" as const }
      if (row.lease_until && new Date(row.lease_until).getTime() > Date.now())
        return { state: "busy" as const }
      const attempt_id = randomUUID()
      await c.query(
        "UPDATE notifications SET status='processing', attempts=attempts+1, attempt_id=$1, lease_until=(CURRENT_TIMESTAMP(3) + INTERVAL '120 seconds') WHERE id=$2",
        [attempt_id, row.id],
      )
      return {
        state: "claimed" as const,
        task: {
          ...message,
          application_id: row.application_id,
          provider_config_id: row.provider_config_id,
          attempt_id,
          attempt: row.attempts + 1,
          ...unseal<
            Pick<
              DeliveryTask,
              "recipient" | "template" | "variables" | "priority"
            >
          >(row.payload, row.application_id),
        },
      }
    })
  }

  /**
   * Records a delivery attempt outcome, schedules retries, and creates a
   * webhook event once the notification reaches a terminal state.
   *
   * @returns Whether the delivery should be retried.
   */
  async finish_delivery(
    id: string,
    result: DeliveryResult,
  ): Promise<{ retry: boolean }> {
    return this.database.transaction(async c => {
      const { rows } = await c.query<Row>(
        "SELECT * FROM notifications WHERE id=$1 AND delivery_id=$2 FOR UPDATE",
        [id, result.delivery_id],
      )
      if (!rows.length) throw new StoreError(404, "Notification not found")
      const row = rows[0]
      if (terminal(row.status)) return { retry: false }
      if (row.attempt_id !== result.attempt_id) return { retry: false }
      if (row.status === "queued") return { retry: true }
      const payload = unseal<
        Pick<DeliveryTask, "recipient" | "template" | "variables" | "priority">
      >(row.payload, row.application_id)
      const tokens = payload.recipient.push_tokens ?? []
      const remaining = result.failed_tokens ?? []
      if (
        !Number.isInteger(result.accepted) ||
        result.accepted < 0 ||
        result.accepted > (row.channel === "email" ? 1 : tokens.length) ||
        (row.channel === "push" &&
          (remaining.length + result.accepted !== tokens.length ||
            new Set(remaining).size !== remaining.length ||
            remaining.some(token => !tokens.includes(token))))
      )
        throw new StoreError(400, "Invalid delivery outcome")
      const accepted = row.accepted + result.accepted
      const failed =
        row.channel === "push" ? remaining.length > 0 : result.accepted === 0
      const retry = failed && row.attempts < 4
      const status = retry
        ? "queued"
        : failed
          ? accepted > 0
            ? "partially_sent"
            : "failed"
          : "sent"
      if (row.channel === "push") payload.recipient.push_tokens = remaining
      await c.query(
        "UPDATE notifications SET status=$1,accepted=$2,payload=$3,lease_until=NULL,error=$4 WHERE id=$5",
        [
          status,
          accepted,
          retry ? seal(payload, row.application_id) : null,
          result.error?.slice(0, 500) ?? null,
          row.id,
        ],
      )
      if (!retry) {
        const { rows: updated } = await c.query<Row>(
          "SELECT * FROM notifications WHERE id=$1",
          [row.id],
        )
        await this.webhooks.create_for_notification(c, record(updated[0]))
      }
      return { retry }
    })
  }

  /**
   * Returns a paginated notification list, optionally filtered by status and
   * channel.
   */
  async notification_page(
    application_id: string,
    limit = 25,
    offset = 0,
    status?: string,
    channel?: string,
  ) {
    pagination(limit, offset)
    const where =
      "application_id=$1" +
      (status ? " AND status=$2" : "") +
      (channel ? ` AND channel=$${status ? 3 : 2}` : "")
    const params: unknown[] = [
      application_id,
      ...(status ? [status] : []),
      ...(channel ? [channel] : []),
    ]
    const { rows } = await this.database.pool.query<Row>(
      `SELECT * FROM notifications WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    )
    const { rows: count } = await this.database.pool.query<Row>(
      `SELECT COUNT(*)::integer AS total FROM notifications WHERE ${where}`,
      params,
    )
    return {
      items: rows.map(record),
      pagination: { limit, offset, total: count[0].total },
    }
  }
}
