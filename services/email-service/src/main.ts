import { require_internal_secret } from "@dns/runtime/http/internal-auth"
import { config } from "@dns/runtime/config"
import {
  deregister_consul_service,
  register_consul_service,
} from "@dns/runtime/discovery/registration"
import { setup_graceful_shutdown } from "@dns/runtime/shutdown"
import logger from "@dns/runtime/logging/logger"

import app from "./app.js"
import send_mail from "./providers/smtp.provider.js"
import { close_connection, consume_queue } from "./consumers/email.consumer.js"

const consul_config = {
  service_name: config.EMAIL_SERVICE,
  service_port: config.EMAIL_SERVICE_PORT,
  consul_host: config.CONSUL_HOST,
  consul_port: config.CONSUL_PORT,
}

/**
 * Starts the email service, its queue consumer, and Consul registration.
 */
const start = async () => {
  require_internal_secret()
  try {
    await app.listen({ port: config.EMAIL_SERVICE_PORT, host: config.HOST })
    logger.info(`Email service listening on port ${config.EMAIL_SERVICE_PORT}`)

    await consume_queue(send_mail)
    await register_consul_service(consul_config)

    logger.info("✅ Email service started successfully")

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
    logger.error(err, `❌ Failed to start ${config.EMAIL_SERVICE}`)
    try {
      await app.close()
    } catch {
      // Cleanup is best effort; exit with failure below.
    }
    process.exit(1)
  }
}

void start()
