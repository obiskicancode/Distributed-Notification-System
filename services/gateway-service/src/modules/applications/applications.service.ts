import {
  activation_context,
  activation_message,
  encrypt_key,
  public_key,
  verify_proof,
} from "@dns/runtime/http/credential-proof"
import { Injectable } from "@nestjs/common"
import { randomBytes, randomUUID } from "node:crypto"
import type { PoolClient } from "pg"
import { StoreError } from "../../common/errors/store-error"
import { hash_secret, matches_secret } from "../../common/security/crypto"
import { audit, type AuditActor } from "../../infrastructure/database/audit"
import { Database } from "../../infrastructure/database/database"
import { ApiKeysRepository } from "../api-keys/api-keys.repository"
import { ApplicationsRepository } from "./applications.repository"
export interface ActivationKeys {
  signing_public_key: string
  encryption_public_key: string
  expires_in_seconds?: number
}

interface ActivationRow {
  id: string
  secret_hash: string
  challenge: string
  signing_public_key: string
  encryption_public_key: string
  usable: boolean
}

@Injectable()
export class ApplicationsService {
  constructor(
    private readonly database: Database,
    private readonly repository: ApplicationsRepository,
    private readonly keys: ApiKeysRepository,
  ) {}

  private validate_activation(input: ActivationKeys) {
    const lifetime = input.expires_in_seconds ?? 900
    if (!Number.isInteger(lifetime) || lifetime < 60 || lifetime > 1800)
      throw new StoreError(
        400,
        "Activation lifetime must be between 60 and 1800 seconds",
      )
    try {
      public_key(input.signing_public_key, "ed25519")
      public_key(input.encryption_public_key, "x25519")
      // Reject unusable X25519 keys (including low-order points) before granting access.
      encrypt_key({}, input.encryption_public_key, "dns-activation-validation")
    } catch {
      throw new StoreError(
        400,
        "Valid Ed25519 signing and X25519 encryption public keys are required",
      )
    }
    return lifetime
  }
  private async insert_activation(
    c: PoolClient,
    application_id: string,
    input: ActivationKeys,
    actor: AuditActor,
    lifetime: number,
  ) {
    const id = randomUUID(),
      secret = randomBytes(32).toString("base64url"),
      challenge = randomBytes(32).toString("base64url")
    const superseded = await c.query<{ id: string }>(
      `UPDATE application_activations SET revoked_at=clock_timestamp()
      WHERE application_id=$1 AND consumed_at IS NULL AND revoked_at IS NULL RETURNING id`,
      [application_id],
    )
    for (const row of superseded.rows)
      await audit(c, application_id, "activation.revoked", actor, row.id, {
        reason: "superseded",
      })
    const { rows } = await c.query(
      `INSERT INTO application_activations
      (id,application_id,secret_hash,challenge,signing_public_key,encryption_public_key,expires_at)
      VALUES ($1,$2,$3,$4,$5,$6,clock_timestamp() + $7 * INTERVAL '1 second') RETURNING expires_at`,
      [
        id,
        application_id,
        hash_secret(secret),
        challenge,
        input.signing_public_key,
        input.encryption_public_key,
        lifetime,
      ],
    )
    await audit(c, application_id, "activation.issued", actor, id, {
      expires_at: rows[0].expires_at,
    })
    return {
      application_id,
      activation_id: id,
      activation_token: `act_${id}.${secret}`,
      challenge,
      expires_at: rows[0].expires_at,
    }
  }
  /** Creates a pending application; no API key exists until proof-bound activation succeeds. */
  async register_application(
    name: string,
    rate_limit: number = 100,
    input: ActivationKeys,
    actor: AuditActor,
  ) {
    if (
      !name.trim() ||
      name.length > 150 ||
      !Number.isInteger(rate_limit) ||
      rate_limit < 1 ||
      rate_limit > 100000
    )
      throw new StoreError(400, "Invalid application name or rate limit")
    const lifetime = this.validate_activation(input)
    return this.database.transaction(async c => {
      const application = {
        id: randomUUID(),
        name,
        rate_limit,
        activation_required: true,
      }
      await c.query(
        "INSERT INTO applications (id,name,rate_limit,activation_required) VALUES ($1,$2,$3,TRUE)",
        [application.id, name, rate_limit],
      )
      await audit(
        c,
        application.id,
        "application.registered",
        actor,
        application.id,
      )
      return {
        application,
        activation: await this.insert_activation(
          c,
          application.id,
          input,
          actor,
          lifetime,
        ),
      }
    })
  }
  /** Reissue an onboarding grant or recover access using newly verified client keys. */
  async issue_activation(
    application_id: string,
    input: ActivationKeys,
    actor: AuditActor,
  ) {
    const lifetime = this.validate_activation(input)
    return this.database.transaction(async c => {
      const { rows } = await c.query(
        "SELECT id FROM applications WHERE id=$1 AND enabled=TRUE FOR UPDATE",
        [application_id],
      )
      if (!rows.length)
        throw new StoreError(404, "Application not found or disabled")
      return this.insert_activation(c, application_id, input, actor, lifetime)
    })
  }
  async revoke_activation(
    application_id: string,
    activation_id: string,
    actor: AuditActor,
  ) {
    return this.database.transaction(async c => {
      await c.query("SELECT id FROM applications WHERE id=$1 FOR UPDATE", [
        application_id,
      ])
      const { rows } = await c.query(
        "SELECT id,revoked_at,consumed_at FROM application_activations WHERE application_id=$1 AND id=$2 FOR UPDATE",
        [application_id, activation_id],
      )
      if (!rows.length) throw new StoreError(404, "Activation not found")
      if (!rows[0].revoked_at && !rows[0].consumed_at) {
        await c.query(
          "UPDATE application_activations SET revoked_at=clock_timestamp() WHERE id=$1",
          [activation_id],
        )
        await audit(
          c,
          application_id,
          "activation.revoked",
          actor,
          activation_id,
        )
      }
    })
  }
  /** Failure records commit as well as success records; failed proofs never consume a grant. */
  async activate_application(
    application_id: string,
    token: string,
    signature: string,
    context: Pick<AuditActor, "ip" | "request_id"> = {},
  ) {
    const match =
      /^act_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/.exec(
        token,
      )
    const actor: AuditActor = { type: "activation", id: match?.[1], ...context }
    const result = await this.database.transaction(async c => {
      const { rows: apps } = await c.query(
        "SELECT id,enabled FROM applications WHERE id=$1 FOR UPDATE",
        [application_id],
      )
      const { rows } = match
        ? await c.query<ActivationRow>(
            `SELECT *, (expires_at>clock_timestamp() AND consumed_at IS NULL AND revoked_at IS NULL) AS usable
        FROM application_activations WHERE id=$1 AND application_id=$2 FOR UPDATE`,
            [match[1], application_id],
          )
        : { rows: [] }
      const grant = rows[0]
      const valid =
        grant &&
        apps[0]?.enabled &&
        grant.usable &&
        matches_secret(match?.[2] ?? "", grant.secret_hash) &&
        verify_proof(
          activation_message(application_id, grant.id, token, grant.challenge),
          signature,
          grant.signing_public_key,
        )
      if (!valid) {
        await audit(
          c,
          apps.length ? application_id : null,
          "activation.rejected",
          actor,
          grant?.id,
        )
        return undefined
      }
      const key = await this.keys.insert_key(
        c,
        application_id,
        "management",
        actor,
      )
      const encrypted_key = encrypt_key(
        key,
        grant.encryption_public_key,
        activation_context(application_id, grant.id),
      )
      await c.query(
        "UPDATE application_activations SET consumed_at=clock_timestamp() WHERE id=$1",
        [grant.id],
      )
      await c.query(
        "UPDATE applications SET activation_required=FALSE WHERE id=$1",
        [application_id],
      )
      await audit(c, application_id, "activation.consumed", actor, grant.id, {
        key_id: key.key_id,
      })
      return {
        application_id,
        activation_id: grant.id,
        encrypted_key,
      }
    })
    if (!result) throw new StoreError(401, "Invalid or unavailable activation")
    return result
  }
  application_details(id: string) {
    return this.repository.application_details(id)
  }
  application_page(limit: number, offset: number) {
    return this.repository.application_page(limit, offset)
  }
  update_application(
    id: string,
    changes: { name?: string; rate_limit?: number; enabled?: boolean },
  ) {
    return this.repository.update_application(id, changes)
  }
  set_enabled(id: string, enabled: boolean) {
    return this.repository.set_enabled(id, enabled)
  }
}
