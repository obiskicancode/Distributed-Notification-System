import axios from "axios"
import { config as config_vars } from "../config/index.js"
import logger from "../logging/logger.js"

/**
 * Connection details used to register a service with Consul.
 */
interface ConsulServiceConfig {
  service_name: string
  service_port: number
  consul_host: string
  consul_port: number
}

/**
 * Registers a service and its health check with the Consul agent.
 *
 * The advertised address is `localhost` in local development and the service
 * name otherwise, so container-to-container discovery resolves correctly.
 *
 * @param config - Service identity and Consul connection details.
 */
export async function register_consul_service(
  config: ConsulServiceConfig,
): Promise<void> {
  const service_id = `${config.service_name}-${config.service_port}`

  const service_address = config_vars.SERVICE_DISCOVERY_USE_LOCALHOST
    ? "localhost"
    : config.service_name

  const body = {
    Name: config.service_name,
    ID: service_id,
    Address: service_address,
    Port: config.service_port,
    Check: {
      HTTP: `http://${service_address}:${config.service_port}/health`,
      Interval: "10s",
    },
  }

  await axios.put(
    `http://${config.consul_host}:${config.consul_port}/v1/agent/service/register`,
    body,
    {
      headers: {
        "Content-Type": "application/json",
      },
    },
  )

  logger.info(
    `✅ [${config.service_name}] Registered with Consul at ${config.consul_host}:${config.consul_port}`,
  )
}

/**
 * Removes a service from the Consul catalog during shutdown.
 *
 * @param config - Service identity and Consul connection details.
 */
export async function deregister_consul_service(
  config: ConsulServiceConfig,
): Promise<void> {
  const service_id = `${config.service_name}-${config.service_port}`

  try {
    await axios.put(
      `http://${config.consul_host}:${config.consul_port}/v1/agent/service/deregister/${service_id}`,
    )
    logger.info(`✅ [${config.service_name}] Deregistered from Consul`)
  } catch (err) {
    logger.error(
      `❌ [${config.service_name}] Failed to deregister from Consul: ${err as Error}`,
    )
  }
}
