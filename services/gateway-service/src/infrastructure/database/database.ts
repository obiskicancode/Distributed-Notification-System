import { createPool, type Pool, type PoolConnection } from "mysql2/promise"
import { encryption_key } from "../../common/security/crypto"
import { management_migrations, migrations } from "./migrations"
import type { Row } from "./row"

export class Database {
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
  async onModuleInit() {
    await this.initialize()
  }
  async onApplicationShutdown() {
    await this.close()
  }
}
