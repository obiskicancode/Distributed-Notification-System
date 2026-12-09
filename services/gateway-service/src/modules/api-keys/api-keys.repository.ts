import type { Application, KeyRole } from "@dns/contracts"
import { Injectable } from "@nestjs/common"
import { randomBytes, randomUUID } from "node:crypto"
import type { PoolClient } from "pg"
import { StoreError } from "../../common/errors/store-error"
import { hash_secret, matches_secret } from "../../common/security/crypto"
import {
  audit,
  system_actor,
  type AuditActor,
} from "../../infrastructure/database/audit"
import { Database } from "../../infrastructure/database/database"
import { pagination } from "../../infrastructure/database/pagination"
import type { Row } from "../../infrastructure/database/row"

@Injectable()
export class ApiKeysRepository {
  constructor(private readonly database: Database) {}

  /** Credential mutation locks serialize issue/rotation/revocation for each tenant. */
  async lock_application(
    c: PoolClient,
    application_id: string,
    actor: AuditActor = system_actor,
  ) {
    const { rows } = await c.query(
      "SELECT id FROM applications WHERE id=$1 AND enabled=TRUE AND activation_required=FALSE FOR UPDATE",
      [application_id],
    )
    if (!rows.length)
      throw new StoreError(404, "Application not found, pending or disabled")
    if (actor.type === "key") {
      const { rows: keys } = await c.query(
        `SELECT id FROM application_keys WHERE id=$1 AND application_id=$2
        AND role='management' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>clock_timestamp()) FOR UPDATE`,
        [actor.id, application_id],
      )
      if (!keys.length)
        throw new StoreError(403, "Active management key required")
    }
  }

  async insert_key(
    c: PoolClient,
    application_id: string,
    role: KeyRole,
    actor: AuditActor = system_actor,
    expires_in_days = 30,
  ) {
    if (!["management", "delivery"].includes(role))
      throw new StoreError(400, "Invalid API key role")
    if (
      !Number.isInteger(expires_in_days) ||
      expires_in_days < 1 ||
      expires_in_days > 90
    )
      throw new StoreError(400, "Key lifetime must be between 1 and 90 days")
    const id = randomUUID(),
      secret = randomBytes(32).toString("base64url")
    const { rows } = await c.query(
      `INSERT INTO application_keys (id,application_id,secret_hash,role,expires_at)
      VALUES ($1,$2,$3,$4,clock_timestamp() + $5 * INTERVAL '1 day') RETURNING expires_at`,
      [id, application_id, hash_secret(secret), role, expires_in_days],
    )
    await audit(c, application_id, "key.issued", actor, id, {
      role,
      expires_at: rows[0].expires_at,
    })
    return {
      key_id: id,
      api_key: `dns_${id}.${secret}`,
      role,
      expires_at: rows[0].expires_at,
    }
  }

  async issue_key(
    application_id: string,
    role: KeyRole = "delivery",
    actor: AuditActor = system_actor,
    expires_in_days = 30,
  ) {
    return this.database.transaction(async c => {
      await this.lock_application(c, application_id, actor)
      return this.insert_key(c, application_id, role, actor, expires_in_days)
    })
  }
  async revoke_key(id: string) {
    const { rows } = await this.database.pool.query<
      Pick<Row, "application_id">
    >("SELECT application_id FROM application_keys WHERE id=$1", [id])
    if (!rows.length) throw new StoreError(404, "API key not found")
    return this.revoke_application_key(rows[0].application_id, id)
  }

  /** Both successful and failed known-key authentications are durably recorded without secrets. */
  async authenticate(
    key: unknown,
    context: Pick<AuditActor, "request_id" | "ip"> = {},
  ): Promise<Application> {
    const match =
      typeof key === "string" &&
      /^dns_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/.exec(
        key,
      )
    if (!match) {
      await audit(
        this.database.pool,
        null,
        "key.authentication_failed",
        { type: "key", ...context },
        undefined,
        { reason: "malformed" },
      )
      throw new StoreError(401, "Invalid application API key")
    }
    const [, id, secret] = match
    const { rows } = await this.database.pool.query<Row & { usable: boolean }>(
      `SELECT a.id,a.name,a.rate_limit,k.secret_hash,k.id AS key_id,k.role,
      (k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at>clock_timestamp()) AND a.enabled AND NOT a.activation_required) AS usable
      FROM application_keys k JOIN applications a ON a.id=k.application_id WHERE k.id=$1`,
      [id],
    )
    const row = rows[0],
      actor: AuditActor = { type: "key", id, ...context }
    if (!row || !matches_secret(secret, row.secret_hash) || !row.usable) {
      await audit(
        this.database.pool,
        row?.id ?? null,
        "key.authentication_failed",
        actor,
        row ? id : undefined,
        { reason: "invalid_or_inactive" },
      )
      throw new StoreError(401, "Invalid application API key")
    }
    await this.database.transaction(async c => {
      await c.query(
        "UPDATE application_keys SET last_used_at=clock_timestamp() WHERE id=$1",
        [id],
      )
      await audit(c, row.id, "key.authenticated", actor, id, { role: row.role })
    })
    return {
      id: row.id,
      name: row.name,
      rate_limit: row.rate_limit,
      key_id: id,
      key_role: row.role,
    }
  }

  async keys(application_id: string, limit = 25, offset = 0) {
    pagination(limit, offset)
    const { rows } = await this.database.pool.query(
      `SELECT id AS key_id,role,created_at,revoked_at,expires_at,last_used_at,replaced_by
      FROM application_keys WHERE application_id=$1 ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3`,
      [application_id, limit, offset],
    )
    const { rows: count } = await this.database.pool.query(
      "SELECT COUNT(*)::integer AS total FROM application_keys WHERE application_id=$1",
      [application_id],
    )
    return { items: rows, pagination: { limit, offset, total: count[0].total } }
  }
  async revoke_application_key(
    application_id: string,
    key_id: string,
    actor: AuditActor = system_actor,
  ) {
    return this.database.transaction(async c => {
      await this.lock_application(c, application_id, actor)
      const { rows } = await c.query(
        "SELECT id,role,revoked_at FROM application_keys WHERE application_id=$1 AND id=$2 FOR UPDATE",
        [application_id, key_id],
      )
      if (!rows.length) throw new StoreError(404, "API key not found")
      if (!rows[0].revoked_at) {
        await c.query(
          "UPDATE application_keys SET revoked_at=clock_timestamp() WHERE id=$1",
          [key_id],
        )
        await audit(c, application_id, "key.revoked", actor, key_id, {
          role: rows[0].role,
        })
      }
    })
  }
  async rotate_key(
    application_id: string,
    key_id: string,
    actor: AuditActor,
    expires_in_days = 30,
  ) {
    return this.database.transaction(async c => {
      await this.lock_application(c, application_id, actor)
      const { rows } = await c.query<Pick<Row, "role">>(
        `SELECT role FROM application_keys WHERE application_id=$1 AND id=$2
        AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>clock_timestamp()) FOR UPDATE`,
        [application_id, key_id],
      )
      if (!rows.length) throw new StoreError(404, "Active API key not found")
      const replacement = await this.insert_key(
        c,
        application_id,
        rows[0].role,
        actor,
        expires_in_days,
      )
      await c.query(
        "UPDATE application_keys SET revoked_at=clock_timestamp(),replaced_by=$1 WHERE id=$2",
        [replacement.key_id, key_id],
      )
      await audit(c, application_id, "key.rotated", actor, key_id, {
        role: rows[0].role,
        replacement_key_id: replacement.key_id,
      })
      return replacement
    })
  }
  async revoke_all_keys(application_id: string, actor: AuditActor) {
    return this.database.transaction(async c => {
      // Operators must also be able to revoke keys on disabled applications.
      const { rows: apps } = await c.query(
        "SELECT id FROM applications WHERE id=$1 FOR UPDATE",
        [application_id],
      )
      if (!apps.length) throw new StoreError(404, "Application not found")
      const { rows } = await c.query<Pick<Row, "id" | "role">>(
        "UPDATE application_keys SET revoked_at=clock_timestamp() WHERE application_id=$1 AND revoked_at IS NULL RETURNING id,role",
        [application_id],
      )
      for (const row of rows)
        await audit(c, application_id, "key.revoked", actor, row.id, {
          role: row.role,
          bulk: true,
        })
    })
  }
  async audit_page(application_id: string | null, limit = 25, offset = 0) {
    pagination(limit, offset)
    const { rows } = await this.database.pool.query(
      `SELECT * FROM credential_audit_events WHERE ($1::uuid IS NULL OR application_id=$1)
      ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3`,
      [application_id, limit, offset],
    )
    const { rows: count } = await this.database.pool.query(
      "SELECT COUNT(*)::integer AS total FROM credential_audit_events WHERE ($1::uuid IS NULL OR application_id=$1)",
      [application_id],
    )
    return { items: rows, pagination: { limit, offset, total: count[0].total } }
  }
  async audit_security(
    event: string,
    actor: AuditActor,
    application_id: string | null = null,
  ) {
    await audit(this.database.pool, application_id, event, actor)
  }
  async claim_operator_nonce(
    nonce: string,
    timestamp = String(Math.floor(Date.now() / 1000)),
  ) {
    return this.database.transaction(async c => {
      await c.query(
        "DELETE FROM operator_request_nonces WHERE expires_at<clock_timestamp()",
      )
      const result = await c.query(
        "INSERT INTO operator_request_nonces(nonce,expires_at) SELECT $1,clock_timestamp() + INTERVAL '2 minutes' WHERE ABS(EXTRACT(EPOCH FROM clock_timestamp()) - $2::double precision) <= 60 ON CONFLICT DO NOTHING",
        [nonce, timestamp],
      )
      return result.rowCount === 1
    })
  }
}
