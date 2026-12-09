import { config } from "@dns/runtime/config"
import { Pool, type PoolClient } from "pg"
import { encryption_key } from "../../common/security/crypto"
import { management_migrations, migrations } from "./migrations"

export class Database {
  private connection?: Pool

  /** Lazily creates the shared PostgreSQL connection pool. */
  get pool(): Pool {
    if (!this.connection) {
      if (!config.NOTIFICATION_SERVICE_DB)
        throw new Error("NOTIFICATION_SERVICE_DB is required")
      this.connection = new Pool({
        connectionString: config.NOTIFICATION_SERVICE_DB,
        max: 10,
        options: "-c timezone=UTC",
      })
    }
    return this.connection
  }

  /** Applies restart-safe schema changes atomically under an advisory lock. */
  async initialize(): Promise<void> {
    encryption_key()
    const c = await this.pool.connect()
    try {
      await c.query("BEGIN")
      await c.query("SET LOCAL lock_timeout = '30s'")
      await c.query("SELECT pg_advisory_xact_lock(1760000000)")
      for (const sql of migrations) await c.query(sql)
      for (const migration of management_migrations)
        await c.query(migration.sql)
      await c.query(
        "INSERT INTO notification_schema_migrations (version) VALUES (2), (3), (4), (5) ON CONFLICT DO NOTHING",
      )
      await c.query("COMMIT")
    } catch (error) {
      await c.query("ROLLBACK")
      throw error
    } finally {
      c.release()
    }
  }

  /** Closes the connection pool if it was opened. */
  async close() {
    if (this.connection) await this.connection.end()
  }

  /** Runs read-committed work, retrying deadlocks and serialization failures. */
  async transaction<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const c = await this.pool.connect()
      try {
        await c.query("BEGIN ISOLATION LEVEL READ COMMITTED")
        const result = await fn(c)
        await c.query("COMMIT")
        return result
      } catch (error) {
        await c.query("ROLLBACK")
        const code = (error as { code?: string }).code
        if (attempt >= 3 || !["40P01", "40001", "55P03"].includes(code ?? ""))
          throw error
      } finally {
        c.release()
      }
      await new Promise(resolve => setTimeout(resolve, 25 + Math.random() * 25))
    }
  }
  async onModuleInit() {
    await this.initialize()
  }
  async onApplicationShutdown() {
    await this.close()
  }
}
