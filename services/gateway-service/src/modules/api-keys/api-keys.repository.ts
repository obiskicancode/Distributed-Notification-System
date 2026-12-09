import { Injectable } from "@nestjs/common"
import { Database } from "../../infrastructure/database/database"
import type { Row } from "../../infrastructure/database/row"
import { StoreError } from "../../common/errors/store-error"
import type { PoolClient } from "pg"
import { randomUUID, randomBytes } from "node:crypto"

import type { Application, KeyRole } from "@dns/contracts"

import { hash_secret, matches_secret } from "../../common/security/crypto"

import { pagination } from "../../infrastructure/database/pagination"
@Injectable()
export class ApiKeysRepository {
  constructor(private readonly database: Database) {}

  /**
   * Inserts a new API key and returns its plaintext value exactly once.
   */
  async insert_key(c: PoolClient, application_id: string, role: KeyRole) {
    if (!["management", "delivery"].includes(role))
      throw new StoreError(400, "Invalid API key role")
    const id = randomUUID(),
      secret = randomBytes(32).toString("base64url")
    await c.query(
      "INSERT INTO application_keys (id,application_id,secret_hash,role) VALUES ($1,$2,$3,$4)",
      [id, application_id, hash_secret(secret), role],
    )
    return { key_id: id, api_key: `dns_${id}.${secret}`, role }
  }

  /**
   * Issues a new key for an existing application.
   */
  async issue_key(application_id: string, role: KeyRole = "delivery") {
    const { rows: apps } = await this.database.pool.query<Row>(
      "SELECT id FROM applications WHERE id=$1 AND enabled=TRUE",
      [application_id],
    )
    if (!apps.length)
      throw new StoreError(404, "Application not found or disabled")
    return this.database.transaction(c =>
      this.insert_key(c, application_id, role),
    )
  }

  /**
   * Revokes a key by ID.
   */
  async revoke_key(id: string) {
    await this.database.pool.query(
      "UPDATE application_keys SET revoked_at=CURRENT_TIMESTAMP(3) WHERE id=$1",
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
      !/^dns_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[A-Za-z0-9_-]{43}$/.test(
        key,
      )
    )
      throw new StoreError(401, "Invalid application API key")
    const [id, secret] = key.slice(4).split(".")
    const { rows } = await this.database.pool.query<Row>(
      `SELECT a.id,a.name,a.rate_limit,k.secret_hash,k.id AS key_id,k.role FROM application_keys k JOIN applications a ON a.id=k.application_id WHERE k.id=$1 AND k.revoked_at IS NULL AND a.enabled=TRUE`,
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
   * Lists key metadata without exposing secrets or hashes.
   */
  async keys(application_id: string, limit = 25, offset = 0) {
    pagination(limit, offset)
    const { rows } = await this.database.pool.query<Row>(
      "SELECT id AS key_id,role,created_at,revoked_at FROM application_keys WHERE application_id=$1 ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3",
      [application_id, limit, offset],
    )
    const { rows: count } = await this.database.pool.query<Row>(
      "SELECT COUNT(*)::integer AS total FROM application_keys WHERE application_id=$1",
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
    return this.database.transaction(async c => {
      const { rows } = await c.query<Row>(
        "SELECT id FROM application_keys WHERE application_id=$1 AND id=$2 FOR UPDATE",
        [application_id, key_id],
      )
      if (!rows.length) throw new StoreError(404, "API key not found")
      await c.query(
        "UPDATE application_keys SET revoked_at=COALESCE(revoked_at,CURRENT_TIMESTAMP(3)) WHERE application_id=$1 AND id=$2",
        [application_id, key_id],
      )
    })
  }
}
