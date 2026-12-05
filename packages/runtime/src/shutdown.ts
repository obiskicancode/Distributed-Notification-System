import logger from "./logging/logger.js"

/**
 * A resource cleanup routine executed during graceful shutdown.
 */
interface ShutdownHandler {
  cleanup: () => Promise<void>
  timeout?: number
}

/**
 * Registers SIGINT and SIGTERM handlers that run cleanup routines before
 * exiting the process.
 *
 * Shutdown is idempotent, each handler is bounded by its own timeout, and the
 * whole process is forced to exit if cleanup exceeds 30 seconds.
 *
 * @param handlers - Cleanup routines to run concurrently.
 */
export function setup_graceful_shutdown(handlers: ShutdownHandler[]): void {
  let is_shutting_down = false

  const graceful_shutdown = async (signal: string) => {
    if (is_shutting_down) {
      logger.warn(`Already shutting down, ignoring ${signal}`)
      return
    }
    is_shutting_down = true

    logger.info(`\n🛑 Received ${signal}, shutting down gracefully...`)

    let shutdown_timeout: NodeJS.Timeout | undefined

    try {
      const max_shutdown_time = 30000
      const shutdown_promise = Promise.all(
        handlers.map(async handler => {
          const handler_timeout = handler.timeout || 10000
          return Promise.race([
            handler.cleanup(),
            new Promise((_, reject) =>
              setTimeout(
                () => reject(new Error("Handler timeout")),
                handler_timeout,
              ),
            ),
          ])
        }),
      )

      shutdown_timeout = setTimeout(() => {
        logger.error(
          `⚠️  Shutdown timeout exceeded (${max_shutdown_time}ms), forcing exit...`,
        )
        process.exit(1)
      }, max_shutdown_time)

      await shutdown_promise
      clearTimeout(shutdown_timeout)

      logger.info("✅ Graceful shutdown completed successfully")
      process.exit(0)
    } catch (error) {
      if (shutdown_timeout) clearTimeout(shutdown_timeout)
      logger.error(`❌ Error during graceful shutdown: ${error as Error}`)
      process.exit(1)
    }
  }

  process.on("SIGINT", () => {
    graceful_shutdown("SIGINT").catch(err => {
      logger.error(`Fatal error during SIGINT shutdown: ${err}`)
      process.exit(1)
    })
  })

  process.on("SIGTERM", () => {
    graceful_shutdown("SIGTERM").catch(err => {
      logger.error(`Fatal error during SIGTERM shutdown: ${err}`)
      process.exit(1)
    })
  })
}
