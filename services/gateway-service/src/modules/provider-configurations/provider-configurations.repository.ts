import { Injectable } from "@nestjs/common"
import { Database } from "../../infrastructure/database/database"
import type { Row } from "../../infrastructure/database/row"
import { StoreError } from "../../common/errors/store-error"
import { randomUUID } from "node:crypto"
import type { ConfigurationKind } from "@dns/contracts"
import { seal, unseal } from "../../common/security/crypto"

@Injectable()
export class ProviderConfigurationsRepository {
  constructor(private readonly database: Database) {}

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
    await this.database.transaction(async c => {
      const { rows: apps } = await c.query<Row>(
        "SELECT id FROM applications WHERE id=$1 AND enabled=TRUE FOR UPDATE",
        [application_id],
      )
      if (!apps.length)
        throw new StoreError(404, "Application not found or disabled")
      await c.query(
        "UPDATE application_configurations SET active=FALSE WHERE application_id=$1 AND kind=$2",
        [application_id, kind],
      )
      await c.query(
        "INSERT INTO application_configurations (id,application_id,kind,ciphertext) VALUES ($1,$2,$3,$4)",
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
    const { rows } = await this.database.pool.query<Row>(
      "SELECT id FROM application_configurations WHERE application_id=$1 AND kind=$2 AND active=TRUE",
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
    const { rows } = await this.database.pool.query<Row>(
      "SELECT ciphertext FROM application_configurations WHERE id=$1 AND application_id=$2 AND kind=$3",
      [id, application_id, kind],
    )
    if (!rows.length) throw new StoreError(404, "Configuration not found")
    return unseal<Record<string, unknown>>(rows[0].ciphertext, application_id)
  }

  /**
   * Lists active configuration metadata for an application.
   */
  async configurations(application_id: string) {
    const { rows } = await this.database.pool.query<Row>(
      "SELECT id AS config_id,kind,created_at FROM application_configurations WHERE application_id=$1 AND active=TRUE ORDER BY kind",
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
    await this.database.pool.query(
      "UPDATE application_configurations SET active=FALSE WHERE application_id=$1 AND kind=$2",
      [application_id, kind],
    )
  }
}
