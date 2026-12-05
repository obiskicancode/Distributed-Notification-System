/**
 * Restart-safe DDL statements applied under a MySQL advisory lock.
 */
export const migrations = [
  `CREATE TABLE IF NOT EXISTS notification_schema_migrations (version INT PRIMARY KEY, applied_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3))`,
  `CREATE TABLE IF NOT EXISTS applications (
    id CHAR(36) PRIMARY KEY, name VARCHAR(150) NOT NULL, enabled BOOLEAN NOT NULL DEFAULT TRUE,
    rate_limit INT UNSIGNED NOT NULL DEFAULT 100, created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3))`,
  `CREATE TABLE IF NOT EXISTS application_keys (
    id CHAR(36) PRIMARY KEY, application_id CHAR(36) NOT NULL, secret_hash CHAR(64) NOT NULL,
    revoked_at TIMESTAMP(3) NULL, created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    FOREIGN KEY (application_id) REFERENCES applications(id), INDEX (application_id))`,
  `CREATE TABLE IF NOT EXISTS application_configurations (
    id CHAR(36) PRIMARY KEY, application_id CHAR(36) NOT NULL, kind VARCHAR(10) NOT NULL,
    ciphertext MEDIUMTEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    FOREIGN KEY (application_id) REFERENCES applications(id), INDEX (application_id, kind, active))`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id CHAR(36) PRIMARY KEY, application_id CHAR(36) NOT NULL, request_id VARCHAR(200) COLLATE utf8mb4_bin NOT NULL,
    channel VARCHAR(10) NOT NULL, payload_hash CHAR(64) NOT NULL, delivery_id CHAR(36) NOT NULL,
    provider_config_id CHAR(36) NOT NULL, template_code VARCHAR(150) NOT NULL, template_version INT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'queued', payload MEDIUMTEXT NULL,
    attempts INT NOT NULL DEFAULT 0, accepted INT NOT NULL DEFAULT 0, attempt_id CHAR(36) NULL,
    lease_until TIMESTAMP(3) NULL, error VARCHAR(500) NULL,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    UNIQUE KEY notification_idempotency (application_id, channel, request_id),
    FOREIGN KEY (application_id) REFERENCES applications(id), INDEX (status, updated_at))`,
  `CREATE TABLE IF NOT EXISTS notification_outbox (
    id CHAR(36) PRIMARY KEY, kind VARCHAR(20) NOT NULL, message JSON NOT NULL,
    lease_token CHAR(36) NULL, lease_until TIMESTAMP(3) NULL, published_at TIMESTAMP(3) NULL,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), INDEX (published_at, lease_until))`,
  `CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id CHAR(36) PRIMARY KEY, application_id CHAR(36) NOT NULL, notification_id CHAR(36) NOT NULL,
    config_id CHAR(36) NOT NULL, event JSON NOT NULL, status VARCHAR(10) NOT NULL DEFAULT 'pending',
    attempts INT NOT NULL DEFAULT 0, error VARCHAR(500) NULL,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    FOREIGN KEY (application_id) REFERENCES applications(id), INDEX (notification_id))`,
]

/**
 * Additive column migrations applied only when the column is absent.
 */
export const management_migrations = [
  {
    table: "application_keys",
    column: "role",
    sql: "ALTER TABLE application_keys ADD COLUMN role VARCHAR(16) NOT NULL DEFAULT 'delivery'",
  },
  {
    table: "webhook_deliveries",
    column: "generation",
    sql: "ALTER TABLE webhook_deliveries ADD COLUMN generation INT NOT NULL DEFAULT 1",
  },
]
