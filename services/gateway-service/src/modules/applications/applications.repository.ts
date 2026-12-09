import { Injectable } from "@nestjs/common"
import { Database } from "../../infrastructure/database/database"
import type { Row } from "../../infrastructure/database/row"
import { StoreError } from "../../common/errors/store-error"
import { randomUUID } from "node:crypto"
import type { Application } from "@dns/contracts"
import { pagination } from "../../infrastructure/database/pagination"
@Injectable()
export class ApplicationsRepository {
  constructor(private readonly database: Database) {}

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
    await this.database.pool.query(
      "INSERT INTO applications (id,name,rate_limit) VALUES ($1,$2,$3)",
      [application.id, name, rate_limit],
    )
    return application
  }

  /**
   * Lists all applications ordered by creation time.
   */
  async list_applications() {
    const { rows } = await this.database.pool.query<Row>(
      "SELECT id,name,enabled,activation_required,rate_limit,created_at FROM applications ORDER BY created_at",
    )
    return rows
  }

  /**
   * Loads an enabled application by ID.
   *
   * @throws {StoreError} When the application is missing or disabled.
   */
  async application(id: string): Promise<Application> {
    const { rows } = await this.database.pool.query<Row>(
      "SELECT id,name,rate_limit FROM applications WHERE id=$1 AND enabled=TRUE",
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
    await this.database.pool.query(
      "UPDATE applications SET enabled=$1 WHERE id=$2",
      [enabled, id],
    )
  }

  /**
   * Loads application details, including disabled applications.
   */
  async application_details(id: string) {
    const { rows } = await this.database.pool.query<Row>(
      "SELECT id,name,enabled,activation_required,rate_limit,created_at FROM applications WHERE id=$1",
      [id],
    )
    if (!rows.length) throw new StoreError(404, "Application not found")
    return {
      id: rows[0].id,
      name: rows[0].name,
      enabled: Boolean(rows[0].enabled),
      activation_required: rows[0].activation_required,
      rate_limit: rows[0].rate_limit,
      created_at: rows[0].created_at,
    }
  }

  /**
   * Returns a paginated list of applications.
   */
  async application_page(limit = 25, offset = 0) {
    pagination(limit, offset)
    const { rows } = await this.database.pool.query<Row>(
      "SELECT id,name,enabled,activation_required,rate_limit,created_at FROM applications ORDER BY created_at DESC,id DESC LIMIT $1 OFFSET $2",
      [limit, offset],
    )
    const { rows: count } = await this.database.pool.query<Row>(
      "SELECT COUNT(*)::integer AS total FROM applications",
    )
    return {
      items: rows.map(row => ({
        id: row.id,
        name: row.name,
        enabled: Boolean(row.enabled),
        activation_required: row.activation_required,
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
    await this.database.pool.query(
      "UPDATE applications SET name=COALESCE($1,name),rate_limit=COALESCE($2,rate_limit),enabled=COALESCE($3,enabled) WHERE id=$4",
      [
        changes.name ?? null,
        changes.rate_limit ?? null,
        changes.enabled ?? null,
        id,
      ],
    )
    return this.application_details(id)
  }
}
