import { require_internal_secret } from "@dns/runtime/http/internal-auth"
import { config } from "@dns/runtime/config"
import {
  deregister_consul_service,
  register_consul_service,
} from "@dns/runtime/discovery/registration"
import { setup_graceful_shutdown } from "@dns/runtime/shutdown"
import logger from "@dns/runtime/logging/logger"
import app from "./app.js"
import { db_destroy, db_init } from "./infrastructure/database/lifecycle.js"

const consul_config = {
  service_name: config.TEMPLATE_SERVICE,
  service_port: config.TEMPLATE_SERVICE_PORT,
  consul_host: config.CONSUL_HOST,
  consul_port: config.CONSUL_PORT,
}

const start = async () => {
  require_internal_secret()
  try {
    await app.ready()
    await db_init()

    await app.listen({ port: config.TEMPLATE_SERVICE_PORT, host: config.HOST })
    logger.info(
      `Template service listening on port ${config.TEMPLATE_SERVICE_PORT}`,
    )

    await register_consul_service(consul_config)

    setup_graceful_shutdown([
      {
        cleanup: async () => {
          await deregister_consul_service(consul_config)
        },
        timeout: 5000,
      },
      {
        cleanup: async () => {
          await db_destroy()
        },
        timeout: 5000,
      },
      {
        cleanup: async () => {
          await app.close()
        },
        timeout: 10000,
      },
    ])
  } catch (err) {
    logger.error(err, `❌ Failed to start ${config.TEMPLATE_SERVICE}`)
    try {
      await app.close()
    } catch {
      // Cleanup is best effort; exit with failure below.
    }
    process.exit(1)
  }
}

async function migrate() {
  try {
    await db_init(true)
  } finally {
    await db_destroy()
  }
}

if (process.argv[2] === "migrate")
  void migrate().catch(error => {
    logger.error(error, "Template database migration failed")
    process.exitCode = 1
  })
else void start()
