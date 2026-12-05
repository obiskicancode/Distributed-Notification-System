import { config } from "@dns/runtime/config"
import {
  deregister_consul_service,
  register_consul_service,
} from "@dns/runtime/discovery/registration"
import { require_internal_secret } from "@dns/runtime/http/internal-auth"
import logger from "@dns/runtime/logging/logger"
import { close_rabbitmq_connection } from "@dns/runtime/messaging/rabbitmq"
import { setup_graceful_shutdown } from "@dns/runtime/shutdown"
import { create_app } from "./app.js"
/**
 * Entry point for the webhook delivery worker.
 *
 * It consumes webhook events, posts signed HTTP requests, reports outcomes to
 * the gateway, retries failures, serves a health endpoint, and registers with
 * Consul.
 */
import { consume_webhooks } from "./consumers/webhook.consumer.js"
async function start() {
  require_internal_secret()
  await consume_webhooks()
  const port = Number(process.env.WEBHOOK_SERVICE_PORT ?? 3005)
  const server = create_app()
  await new Promise<void>(resolve => server.listen(port, "0.0.0.0", resolve))
  const consul = {
    service_name: "webhook-service",
    service_port: port,
    consul_host: config.CONSUL_HOST,
    consul_port: config.CONSUL_PORT,
  }
  await register_consul_service(consul)
  setup_graceful_shutdown([
    { cleanup: () => deregister_consul_service(consul), timeout: 5000 },
    { cleanup: close_rabbitmq_connection, timeout: 5000 },
    {
      cleanup: () =>
        new Promise<void>((resolve, reject) =>
          server.close(error => (error ? reject(error) : resolve())),
        ),
      timeout: 5000,
    },
  ])
  logger.info("Webhook service started")
}
void start().catch(() => {
  logger.error("Failed to start webhook service")
  process.exit(1)
})
