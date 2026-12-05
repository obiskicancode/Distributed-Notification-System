import { require_internal_secret } from "@dns/runtime/http/internal-auth"
import logger from "@dns/runtime/logging/logger"
import app from "./app.js"
import { close_connection, consume_queue } from "./consumers/push.consumer.js"
import { send_push_notification } from "./providers/firebase.provider.js"

import { config } from "@dns/runtime/config"
import {
  deregister_consul_service,
  register_consul_service,
} from "@dns/runtime/discovery/registration"
import { setup_graceful_shutdown } from "@dns/runtime/shutdown"

const consul_config = {
  service_name: config.PUSH_SERVICE,
  service_port: config.PUSH_SERVICE_PORT,
  consul_host: config.CONSUL_HOST,
  consul_port: config.CONSUL_PORT,
}

/**
 * Starts the push service, its queue consumer, and Consul registration.
 */
const start = async () => {
  require_internal_secret()
  try {
    await app.listen({ port: config.PUSH_SERVICE_PORT, host: config.HOST })
    logger.info(`Push service listening on port ${config.PUSH_SERVICE_PORT}`)

    await consume_queue(send_push_notification)
    await register_consul_service(consul_config)

    logger.info("✅ Push service started successfully")

    setup_graceful_shutdown([
      {
        cleanup: async () => {
          await close_connection()
        },
        timeout: 5000,
      },
      {
        cleanup: async () => {
          await deregister_consul_service(consul_config)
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
    logger.error(err, `❌ Failed to start ${config.PUSH_SERVICE}`)
    try {
      await app.close()
    } catch {
      // Cleanup is best effort; exit with failure below.
    }
    process.exit(1)
  }
}

void start()
