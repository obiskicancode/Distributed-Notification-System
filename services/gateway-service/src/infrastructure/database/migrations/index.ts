/**
 * Restart-safe DDL statements applied under a PostgreSQL transaction advisory lock.
 */
export const migrations = [
  `CREATE TABLE IF NOT EXISTS notification_schema_migrations (version INT PRIMARY KEY, applied_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3))`,

  `CREATE TABLE IF NOT EXISTS applications (
    id UUID PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    rate_limit INT NOT NULL DEFAULT 100,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3))`,

  `CREATE TABLE IF NOT EXISTS application_keys (
    id UUID PRIMARY KEY,
    application_id UUID NOT NULL,
    secret_hash CHAR(64) NOT NULL,
    revoked_at TIMESTAMPTZ(3) NULL,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    FOREIGN KEY (application_id) REFERENCES applications(id))`,

  `CREATE TABLE IF NOT EXISTS application_configurations (
    id UUID PRIMARY KEY,
    application_id UUID NOT NULL,
    kind VARCHAR(10) NOT NULL,
    ciphertext TEXT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    FOREIGN KEY (application_id) REFERENCES applications(id))`,

  `CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY,
    application_id UUID NOT NULL,
    request_id VARCHAR(200) COLLATE "C" NOT NULL,
    channel VARCHAR(10) NOT NULL,
    payload_hash CHAR(64) NOT NULL,
    delivery_id UUID NOT NULL,
    provider_config_id UUID NOT NULL,
    template_code VARCHAR(150) NOT NULL,
    template_version INT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'queued',
    payload TEXT NULL,
    attempts INT NOT NULL DEFAULT 0,
    accepted INT NOT NULL DEFAULT 0,
    attempt_id UUID NULL,
    lease_until TIMESTAMPTZ(3) NULL,
    error VARCHAR(500) NULL,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT notification_idempotency UNIQUE (application_id, channel, request_id),
    FOREIGN KEY (application_id) REFERENCES applications(id))`,

  `CREATE TABLE IF NOT EXISTS notification_outbox (
    id UUID PRIMARY KEY,
    kind VARCHAR(20) NOT NULL,
    message JSONB NOT NULL,
    lease_token UUID NULL,
    lease_until TIMESTAMPTZ(3) NULL,
    published_at TIMESTAMPTZ(3) NULL,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3))`,

  `CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id UUID PRIMARY KEY,
    application_id UUID NOT NULL,
    notification_id UUID NOT NULL,
    config_id UUID NOT NULL,
    event JSONB NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'pending',
    attempts INT NOT NULL DEFAULT 0,
    error VARCHAR(500) NULL,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    FOREIGN KEY (application_id) REFERENCES applications(id))`,
  `CREATE TABLE IF NOT EXISTS application_activations (
    id UUID PRIMARY KEY, application_id UUID NOT NULL REFERENCES applications(id),
    secret_hash CHAR(64) NOT NULL, challenge VARCHAR(43) NOT NULL,
    signing_public_key TEXT NOT NULL, encryption_public_key TEXT NOT NULL,
    expires_at TIMESTAMPTZ(3) NOT NULL, consumed_at TIMESTAMPTZ(3), revoked_at TIMESTAMPTZ(3),
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3))`,
  `CREATE INDEX IF NOT EXISTS application_activations_lookup ON application_activations(application_id)`,

  `CREATE TABLE IF NOT EXISTS credential_audit_events (
    id UUID PRIMARY KEY, application_id UUID, event VARCHAR(60) NOT NULL,
    actor_type VARCHAR(16) NOT NULL, actor_id VARCHAR(128), subject_id UUID,
    request_id VARCHAR(128), ip VARCHAR(64), metadata JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3))`,
  `CREATE INDEX IF NOT EXISTS credential_audit_lookup ON credential_audit_events(application_id,created_at DESC,id DESC)`,

  `CREATE TABLE IF NOT EXISTS operator_request_nonces (nonce UUID PRIMARY KEY, expires_at TIMESTAMPTZ NOT NULL)`,

  `CREATE INDEX IF NOT EXISTS operator_nonce_expiry ON operator_request_nonces(expires_at)`,

  `CREATE INDEX IF NOT EXISTS application_keys_lookup ON application_keys (application_id)`,

  `CREATE INDEX IF NOT EXISTS application_configurations_lookup ON application_configurations (application_id, kind, active)`,

  `CREATE INDEX IF NOT EXISTS notifications_lookup ON notifications (status, updated_at)`,
  `CREATE INDEX IF NOT EXISTS notification_outbox_lookup ON notification_outbox (published_at, lease_until)`,
  `CREATE INDEX IF NOT EXISTS webhook_deliveries_lookup ON webhook_deliveries (notification_id)`,
  `CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
    BEGIN NEW.updated_at = clock_timestamp(); RETURN NEW; END;
    $$ LANGUAGE plpgsql`,

  `CREATE OR REPLACE TRIGGER notifications_updated_at BEFORE UPDATE ON notifications
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()`,

  `CREATE OR REPLACE TRIGGER webhook_deliveries_updated_at BEFORE UPDATE ON webhook_deliveries
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()`,
]

/**
 * Additive column migrations applied only when the column is absent.
 */
export const management_migrations = [
  {
    table: "applications",
    column: "activation_required",
    sql: "ALTER TABLE applications ADD COLUMN IF NOT EXISTS activation_required BOOLEAN NOT NULL DEFAULT FALSE",
  },
  {
    table: "application_keys",
    column: "expires_at",
    sql: "ALTER TABLE application_keys ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ(3)",
  },
  {
    table: "application_keys",
    column: "last_used_at",
    sql: "ALTER TABLE application_keys ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ(3)",
  },
  {
    table: "application_keys",
    column: "replaced_by",
    sql: "ALTER TABLE application_keys ADD COLUMN IF NOT EXISTS replaced_by UUID",
  },
  {
    table: "application_keys",
    column: "role",
    sql: "ALTER TABLE application_keys ADD COLUMN IF NOT EXISTS role VARCHAR(16) NOT NULL DEFAULT 'delivery'",
  },
  {
    table: "webhook_deliveries",
    column: "generation",
    sql: "ALTER TABLE webhook_deliveries ADD COLUMN IF NOT EXISTS generation INT NOT NULL DEFAULT 1",
  },
]
