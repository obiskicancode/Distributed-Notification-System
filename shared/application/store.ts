import {
  createPool,
  type Pool,
  type PoolConnection,
  type RowDataPacket,
} from "mysql2/promise"
import { randomBytes, randomUUID } from "node:crypto"
import type {
  Application,
  KeyRole,
  ConfigurationKind,
  DeliveryMessage,
  DeliveryResult,
  DeliveryTask,
  NotificationInput,
  NotificationRecord,
  TemplateSnapshot,
  WebhookEvent,
} from "./contracts.js"
import {
  encryption_key,
  hash_secret,
  matches_secret,
  seal,
  unseal,
} from "./crypto.js"
import { migrations, management_migrations } from "./migrations.js"

interface Row extends RowDataPacket {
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
/**
 * Error carrying an HTTP status code for store-level failures.
 */
export class StoreError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const json = <T>(value: string | T): T =>
  typeof value === "string" ? (JSON.parse(value) as T) : value
const terminal = (status: string) =>
  ["sent", "failed", "partially_sent"].includes(status)
const record = (row: Row): NotificationRecord => ({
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

/**
 * MySQL-backed persistence for applications, configuration, notifications,
 * the outbox, and webhook deliveries.
 *
 * Connections and queues use MySQL primitives to make notification acceptance,
 * delivery claiming, and webhook generation safe across replicas.
 */
export class NotificationStore {
  private connection?: Pool
  /**
   * Lazily creates the shared MySQL connection pool.
   */
  get pool(): Pool {
    if (!this.connection) {
      if (!process.env.NOTIFICATION_SERVICE_DB)
        throw new Error("NOTIFICATION_SERVICE_DB is required")
      this.connection = createPool({
        uri: process.env.NOTIFICATION_SERVICE_DB,
        connectionLimit: 10,
        timezone: "Z",
      })
    }
    return this.connection
  }

  /**
   * Applies the schema and additive migrations under an advisory lock.
   */
  async initialize(): Promise<void> {
    encryption_key()
    const c = await this.pool.getConnection()
    try {
      const [lock] = await c.query<Row[]>(
        "SELECT GET_LOCK('notification_schema_v2', 30) AS acquired",
      )
      if (!lock[0].acquired)
        throw new Error("Could not lock notification schema migration")
      for (const sql of migrations) await c.query(sql)
      for (const migration of management_migrations) {
        const [columns] = await c.execute<Row[]>(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?",
          [migration.table, migration.column],
        )
        if (!columns.length) await c.query(migration.sql)
      }
      await c.query(
        "INSERT IGNORE INTO notification_schema_migrations (version) VALUES (3)",
      )
      await c.query(
        "INSERT IGNORE INTO notification_schema_migrations (version) VALUES (2)",
      )
    } finally {
      await c.query("SELECT RELEASE_LOCK('notification_schema_v2')")
      c.release()
    }
  }

  /**
   * Closes the connection pool if it was opened.
   */
  async close() {
    if (this.connection) await this.connection.end()
  }

  /**
   * Runs a callback in a read-committed transaction, retrying deadlocks and
   * lock wait timeouts up to three times.
   *
   * @param fn - Work to execute with the transaction connection.
   */
  async transaction<T>(fn: (c: PoolConnection) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const c = await this.pool.getConnection()
      try {
        await c.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED")
        await c.beginTransaction()
        const result = await fn(c)
        await c.commit()
        return result
      } catch (error) {
        await c.rollback()
        const code = (error as { code?: string }).code
        if (
          attempt >= 3 ||
          !["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(code ?? "")
        )
          throw error
      } finally {
        c.release()
      }
      await new Promise(resolve => setTimeout(resolve, 25 + Math.random() * 25))
    }
  }
  /**
   * Creates an application without issuing an API key.
   *
   * @param name - Display name, up to 150 characters.
   * @param rate_limit - Requests allowed per minute.
   * @returns The created application.
   */
  async create_application(
    name: string,
    rate_limit = 100,
  ): Promise<Application> {
    if (
      !name.trim() ||
      name.length > 150 ||
      !Number.isInteger(rate_limit) ||
      rate_limit < 1
    )
      throw new StoreError(400, "Invalid application name or rate limit")
    const application = { id: randomUUID(), name, rate_limit }
    await this.pool.execute(
      "INSERT INTO applications (id,name,rate_limit) VALUES (?,?,?)",
      [application.id, name, rate_limit],
    )
    return application
  }
  /**
   * Lists all applications ordered by creation time.
   */
  async list_applications() {
    const [rows] = await this.pool.query<Row[]>(
      "SELECT id,name,enabled,rate_limit,created_at FROM applications ORDER BY created_at",
    )
    return rows
  }

  /**
   * Loads an enabled application by ID.
   *
   * @throws {StoreError} When the application is missing or disabled.
   */
  async application(id: string): Promise<Application> {
    const [rows] = await this.pool.execute<Row[]>(
      "SELECT id,name,rate_limit FROM applications WHERE id=? AND enabled=TRUE",
      [id],
    )
    if (!rows.length)
      throw new StoreError(404, "Application not found or disabled")
    return rows[0] as unknown as Application
  }
  /**
   * Enables or disables an application.
   */
  async set_enabled(id: string, enabled: boolean) {
    await this.pool.execute("UPDATE applications SET enabled=? WHERE id=?", [
      enabled,
      id,
    ])
  }

  /**
   * Inserts a new API key and returns its plaintext value exactly once.
   */
  private async insert_key(
    c: PoolConnection,
    application_id: string,
    role: KeyRole,
  ) {
    if (!["management", "delivery"].includes(role))
      throw new StoreError(400, "Invalid API key role")
    const id = randomUUID(),
      secret = randomBytes(32).toString("base64url")
    await c.execute(
      "INSERT INTO application_keys (id,application_id,secret_hash,role) VALUES (?,?,?,?)",
      [id, application_id, hash_secret(secret), role],
    )
    return { key_id: id, api_key: `dns_${id}.${secret}`, role }
  }
  /**
   * Atomically creates an application and its initial management key.
   */
  async register_application(name: string, rate_limit = 100) {
    if (
      !name.trim() ||
      name.length > 150 ||
      !Number.isInteger(rate_limit) ||
      rate_limit < 1 ||
      rate_limit > 100000
    )
      throw new StoreError(400, "Invalid application name or rate limit")
    return this.transaction(async c => {
      const application = { id: randomUUID(), name, rate_limit }
      await c.execute(
        "INSERT INTO applications (id,name,rate_limit) VALUES (?,?,?)",
        [application.id, name, rate_limit],
      )
      const key = await this.insert_key(c, application.id, "management")
      return { application, key }
    })
  }
  /**
   * Issues a new key for an existing application.
   */
  async issue_key(application_id: string, role: KeyRole = "delivery") {
    await this.application(application_id)
    return this.transaction(c => this.insert_key(c, application_id, role))
  }

  /**
   * Revokes a key by ID.
   */
  async revoke_key(id: string) {
    await this.pool.execute(
      "UPDATE application_keys SET revoked_at=CURRENT_TIMESTAMP(3) WHERE id=?",
      [id],
    )
  }

  /**
   * Authenticates an application API key and returns its tenancy context.
   *
   * @throws {StoreError} When the key is malformed, revoked, or disabled.
   */
  async authenticate(key: unknown): Promise<Application> {
    if (
      typeof key !== "string" ||
      !/^dns_[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/.test(key)
    )
      throw new StoreError(401, "Invalid application API key")
    const [id, secret] = key.slice(4).split(".")
    const [rows] = await this.pool.execute<Row[]>(
      `SELECT a.id,a.name,a.rate_limit,k.secret_hash,k.id AS key_id,k.role FROM application_keys k JOIN applications a ON a.id=k.application_id WHERE k.id=? AND k.revoked_at IS NULL AND a.enabled=TRUE`,
      [id],
    )
    if (!rows.length || !matches_secret(secret, rows[0].secret_hash))
      throw new StoreError(401, "Invalid application API key")
    return {
      id: rows[0].id,
      name: rows[0].name,
      rate_limit: rows[0].rate_limit,
      key_id: rows[0].key_id,
      key_role: rows[0].role,
    }
  }

  /**
   * Encrypts and stores a new active configuration version, deactivating the
   * previous version for the same kind.
   */
  async configure(
    application_id: string,
    kind: ConfigurationKind,
    value: unknown,
  ) {
    const id = randomUUID()
    await this.transaction(async c => {
      const [apps] = await c.execute<Row[]>(
        "SELECT id FROM applications WHERE id=? AND enabled=TRUE FOR UPDATE",
        [application_id],
      )
      if (!apps.length)
        throw new StoreError(404, "Application not found or disabled")
      await c.execute(
        "UPDATE application_configurations SET active=FALSE WHERE application_id=? AND kind=?",
        [application_id, kind],
      )
      await c.execute(
        "INSERT INTO application_configurations (id,application_id,kind,ciphertext) VALUES (?,?,?,?)",
        [id, application_id, kind, seal(value, application_id)],
      )
    })
    return { config_id: id, kind }
  }

  /**
   * Returns the active configuration ID for a kind.
   *
   * @throws {StoreError} When the application has no active configuration.
   */
  async configuration_id(application_id: string, kind: ConfigurationKind) {
    const [rows] = await this.pool.execute<Row[]>(
      "SELECT id FROM application_configurations WHERE application_id=? AND kind=? AND active=TRUE",
      [application_id, kind],
    )
    if (!rows.length)
      throw new StoreError(422, `Application has no ${kind} configuration`)
    return rows[0].id
  }

  /**
   * Loads and decrypts a configuration version.
   */
  async configuration(
    id: string,
    application_id: string,
    kind: ConfigurationKind,
  ) {
    const [rows] = await this.pool.execute<Row[]>(
      "SELECT ciphertext FROM application_configurations WHERE id=? AND application_id=? AND kind=?",
      [id, application_id, kind],
    )
    if (!rows.length) throw new StoreError(404, "Configuration not found")
    return unseal<Record<string, unknown>>(rows[0].ciphertext, application_id)
  }

  /**
   * Validates pagination bounds shared by list endpoints.
   */
  private pagination(limit: number, offset: number) {
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isInteger(offset) ||
      offset < 0
    )
      throw new StoreError(400, "Invalid pagination")
  }
  /**
   * Loads application details, including disabled applications.
   */
  async application_details(id: string) {
    const [rows] = await this.pool.execute<Row[]>(
      "SELECT id,name,enabled,rate_limit,created_at FROM applications WHERE id=?",
      [id],
    )
    if (!rows.length) throw new StoreError(404, "Application not found")
    return {
      id: rows[0].id,
      name: rows[0].name,
      enabled: Boolean(rows[0].enabled),
      rate_limit: rows[0].rate_limit,
      created_at: rows[0].created_at,
    }
  }
  /**
   * Returns a paginated list of applications.
   */
  async application_page(limit = 25, offset = 0) {
    this.pagination(limit, offset)
    const [rows] = await this.pool.query<Row[]>(
      "SELECT id,name,enabled,rate_limit,created_at FROM applications ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?",
      [limit, offset],
    )
    const [count] = await this.pool.query<Row[]>(
      "SELECT COUNT(*) AS total FROM applications",
    )
    return {
      items: rows.map(row => ({
        id: row.id,
        name: row.name,
        enabled: Boolean(row.enabled),
        rate_limit: row.rate_limit,
        created_at: row.created_at,
      })),
      pagination: { limit, offset, total: count[0].total },
    }
  }
  /**
   * Updates an application's name, rate limit, or enablement.
   */
  async update_application(
    id: string,
    changes: { name?: string; rate_limit?: number; enabled?: boolean },
  ) {
    if (
      changes.name !== undefined &&
      (!changes.name.trim() || changes.name.length > 150)
    )
      throw new StoreError(400, "Invalid application name")
    if (
      changes.rate_limit !== undefined &&
      (!Number.isInteger(changes.rate_limit) ||
        changes.rate_limit < 1 ||
        changes.rate_limit > 100000)
    )
      throw new StoreError(400, "Invalid application rate limit")
    await this.application_details(id)
    await this.pool.execute(
      "UPDATE applications SET name=COALESCE(?,name),rate_limit=COALESCE(?,rate_limit),enabled=COALESCE(?,enabled) WHERE id=?",
      [
        changes.name ?? null,
        changes.rate_limit ?? null,
        changes.enabled ?? null,
        id,
      ],
    )
    return this.application_details(id)
  }
  /**
   * Lists key metadata without exposing secrets or hashes.
   */
  async keys(application_id: string, limit = 25, offset = 0) {
    this.pagination(limit, offset)
    const [rows] = await this.pool.query<Row[]>(
      "SELECT id AS key_id,role,created_at,revoked_at FROM application_keys WHERE application_id=? ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?",
      [application_id, limit, offset],
    )
    const [count] = await this.pool.execute<Row[]>(
      "SELECT COUNT(*) AS total FROM application_keys WHERE application_id=?",
      [application_id],
    )
    return {
      items: rows.map(row => ({
        key_id: row.key_id,
        role: row.role,
        created_at: row.created_at,
        revoked_at: row.revoked_at,
      })),
      pagination: { limit, offset, total: count[0].total },
    }
  }
  /**
   * Revokes one of an application's keys.
   */
  async revoke_application_key(application_id: string, key_id: string) {
    return this.transaction(async c => {
      const [rows] = await c.execute<Row[]>(
        "SELECT id FROM application_keys WHERE application_id=? AND id=? FOR UPDATE",
        [application_id, key_id],
      )
      if (!rows.length) throw new StoreError(404, "API key not found")
      await c.execute(
        "UPDATE application_keys SET revoked_at=COALESCE(revoked_at,CURRENT_TIMESTAMP(3)) WHERE application_id=? AND id=?",
        [application_id, key_id],
      )
    })
  }
  /**
   * Lists active configuration metadata for an application.
   */
  async configurations(application_id: string) {
    const [rows] = await this.pool.execute<Row[]>(
      "SELECT id AS config_id,kind,created_at FROM application_configurations WHERE application_id=? AND active=TRUE ORDER BY kind",
      [application_id],
    )
    return rows.map(row => ({
      config_id: row.config_id,
      kind: row.kind,
      created_at: row.created_at,
    }))
  }
  /**
   * Returns non-sensitive configuration fields for inspection.
   */
  async configuration_summary(application_id: string, kind: ConfigurationKind) {
    const id = await this.configuration_id(application_id, kind)
    const configuration = await this.configuration(id, application_id, kind)
    const fields =
      kind === "email"
        ? ["host", "port", "secure", "require_tls", "user", "from"]
        : kind === "push"
          ? ["project_id", "client_email"]
          : ["url"]
    return {
      config_id: id,
      kind,
      configuration: Object.fromEntries(
        fields
          .filter(field => field in configuration)
          .map(field => [field, configuration[field]]),
      ),
    }
  }
  /**
   * Deactivates a configuration kind.
   *
   * Historical versions remain readable only by workers processing jobs that
   * were accepted while they were active.
   */
  async remove_configuration(application_id: string, kind: ConfigurationKind) {
    await this.pool.execute(
      "UPDATE application_configurations SET active=FALSE WHERE application_id=? AND kind=?",
      [application_id, kind],
    )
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
    this.pagination(limit, offset)
    const where =
      "application_id=?" +
      (status ? " AND status=?" : "") +
      (channel ? " AND channel=?" : "")
    const params: unknown[] = [
      application_id,
      ...(status ? [status] : []),
      ...(channel ? [channel] : []),
    ]
    const [rows] = await this.pool.query<Row[]>(
      `SELECT * FROM notifications WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    )
    const [count] = await this.pool.query<Row[]>(
      `SELECT COUNT(*) AS total FROM notifications WHERE ${where}`,
      params,
    )
    return {
      items: rows.map(record),
      pagination: { limit, offset, total: count[0].total },
    }
  }
  /**
   * Returns a paginated list of webhook delivery outcomes.
   */
  async webhook_page(application_id: string, limit = 25, offset = 0) {
    this.pagination(limit, offset)
    const [rows] = await this.pool.query<Row[]>(
      "SELECT id,notification_id,config_id,status,attempts,error,generation,created_at,updated_at FROM webhook_deliveries WHERE application_id=? ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?",
      [application_id, limit, offset],
    )
    const [count] = await this.pool.execute<Row[]>(
      "SELECT COUNT(*) AS total FROM webhook_deliveries WHERE application_id=?",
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
    const [rows] = await this.pool.execute<Row[]>(
      "SELECT id,notification_id,config_id,status,attempts,error,generation,event,created_at,updated_at FROM webhook_deliveries WHERE application_id=? AND id=?",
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
    return this.transaction(async c => {
      const [rows] = await c.execute<Row[]>(
        "SELECT generation,status FROM webhook_deliveries WHERE id=? AND application_id=? FOR UPDATE",
        [id, application_id],
      )
      if (!rows.length) throw new StoreError(404, "Webhook delivery not found")
      if (rows[0].status !== "failed")
        throw new StoreError(
          409,
          "Only failed webhook deliveries can be retried",
        )
      const generation = rows[0].generation + 1
      await c.execute(
        "UPDATE webhook_deliveries SET status='pending',attempts=0,error=NULL,generation=? WHERE id=? AND application_id=?",
        [generation, id, application_id],
      )
      await this.outbox(c, "webhook", {
        schema_version: 2,
        event_id: id,
        generation,
      })
      return { event_id: id, status: "pending", generation }
    })
  }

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
    const [rows] = await this.pool.execute<Row[]>(
      "SELECT * FROM notifications WHERE application_id=? AND channel=? AND request_id=?",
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
      await this.transaction(async c => {
        const payload = seal(
          {
            recipient: input.recipient,
            template,
            variables: input.variables,
            priority: input.priority,
          },
          application_id,
        )
        await c.execute(
          `INSERT INTO notifications (id,application_id,request_id,channel,payload_hash,delivery_id,provider_config_id,template_code,template_version,payload) VALUES (?,?,?,?,?,?,?,?,?,?)`,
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
        await this.outbox(c, "notification", {
          schema_version: 2,
          notification_id: id,
          delivery_id,
          notification_type: input.notification_type,
        })
      })
    } catch (error) {
      if ((error as { code?: string }).code !== "ER_DUP_ENTRY") throw error
      return (await this.existing(application_id, input, fingerprint))!
    }
    return await this.get_notification(id, application_id)
  }

  /**
   * Loads a notification scoped to its owning application.
   */
  async get_notification(id: string, application_id: string) {
    const [rows] = await this.pool.execute<Row[]>(
      "SELECT * FROM notifications WHERE id=? AND application_id=?",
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
    return this.transaction(async c => {
      const [rows] = await c.execute<Row[]>(
        "SELECT * FROM notifications WHERE id=? AND delivery_id=? AND channel=? FOR UPDATE",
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
      await c.execute(
        "UPDATE notifications SET status='processing', attempts=attempts+1, attempt_id=?, lease_until=DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 120 SECOND) WHERE id=?",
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
    return this.transaction(async c => {
      const [rows] = await c.execute<Row[]>(
        "SELECT * FROM notifications WHERE id=? AND delivery_id=? FOR UPDATE",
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
      await c.execute(
        "UPDATE notifications SET status=?,accepted=?,payload=?,lease_until=NULL,error=? WHERE id=?",
        [
          status,
          accepted,
          retry ? seal(payload, row.application_id) : null,
          result.error?.slice(0, 500) ?? null,
          row.id,
        ],
      )
      if (!retry) {
        const [updated] = await c.execute<Row[]>(
          "SELECT * FROM notifications WHERE id=?",
          [row.id],
        )
        const [configs] = await c.execute<Row[]>(
          "SELECT id FROM application_configurations WHERE application_id=? AND kind='webhook' AND active=TRUE",
          [row.application_id],
        )
        if (configs.length) {
          const event_id = randomUUID()
          const event: WebhookEvent = {
            id: event_id,
            type: `notification.${status}` as WebhookEvent["type"],
            created_at: new Date().toISOString(),
            data: record(updated[0]),
          }
          await c.execute(
            "INSERT INTO webhook_deliveries (id,application_id,notification_id,config_id,event) VALUES (?,?,?,?,?)",
            [
              event_id,
              row.application_id,
              row.id,
              configs[0].id,
              JSON.stringify(event),
            ],
          )
          await this.outbox(c, "webhook", { schema_version: 2, event_id })
        }
      }
      return { retry }
    })
  }

  /**
   * Inserts a message into the transactional outbox.
   */
  private async outbox(c: PoolConnection, kind: string, message: unknown) {
    await c.execute(
      "INSERT INTO notification_outbox (id,kind,message) VALUES (?,?,?)",
      [randomUUID(), kind, JSON.stringify(message)],
    )
  }
  /**
   * Leases a batch of unpublished outbox messages.
   */
  async claim_outbox() {
    return this.transaction(async c => {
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
    await this.pool.execute(
      "UPDATE notification_outbox SET published_at=UTC_TIMESTAMP(3),lease_until=NULL WHERE id=? AND lease_token=?",
      [id, token],
    )
  }

  /**
   * Releases an outbox lease so the message can be retried.
   */
  async release_outbox(id: string, token: string) {
    await this.pool.execute(
      "UPDATE notification_outbox SET lease_until=NULL WHERE id=? AND lease_token=?",
      [id, token],
    )
  }

  /**
   * Loads the worker-facing view of a webhook delivery.
   */
  async webhook(id: string) {
    const [rows] = await this.pool.execute<Row[]>(
      "SELECT * FROM webhook_deliveries WHERE id=?",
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
    await this.pool.execute(
      "UPDATE webhook_deliveries SET attempts=GREATEST(attempts,?),status=IF(?,'sent',IF(? >= 8,'failed','pending')),error=? WHERE id=? AND generation=? AND status='pending'",
      [attempt, success, attempt, error?.slice(0, 500) ?? null, id, generation],
    )
  }
}
