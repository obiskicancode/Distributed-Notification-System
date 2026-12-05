import axios from "axios"
import { config } from "../config/index.js"
import type { Service } from "@dns/contracts"
import circuit_breaker from "../http/circuit-breaker.js"

/**
 * Resolves a service instance through Consul's catalog API.
 *
 * @param serviceName - Consul service name to look up.
 * @returns The first healthy service instance registered for the name.
 * @throws When Consul is unreachable, returns a non-200 response, or has no
 * instance registered for the service.
 */
const discover_service = async (serviceName: string): Promise<Service> => {
  const breaker = circuit_breaker<Service>(async () => {
    const res = await axios.get(
      `http://${config.CONSUL_HOST}:${config.CONSUL_PORT}/v1/catalog/service/${serviceName}`,
    )

    if (res.status !== 200) {
      throw new Error(
        `Consul lookup failed for '${serviceName}': ${res.status} ${res.statusText}`,
      )
    }

    if (!res.data.length) {
      throw new Error(`Service '${serviceName}' not found in Consul.`)
    }

    return res.data[0] as Service
  }, serviceName)

  const service = breaker.fire()

  return service
}

export default discover_service
