import axios from "axios"
import { config } from "../config/index.js"
import discover_service from "../utils/discover_service.js"
/**
 * Calls an authenticated internal gateway endpoint from a worker.
 *
 * A request body selects `POST`; omitting it issues a `GET`.
 *
 * @param path - Path below `/api/v1/internal`.
 * @param body - Optional JSON request body.
 * @returns The parsed response body.
 */
export async function worker_api<T>(path: string, body?: unknown): Promise<T> {
  const service = await discover_service(config.GATEWAY_SERVICE)
  const host = config.SERVICE_DISCOVERY_USE_LOCALHOST
    ? "localhost"
    : service.ServiceAddress || service.Address
  const response = await axios.request<T>({
    url: `http://${host}:${service.ServicePort}/api/v1/internal${path}`,
    method: body === undefined ? "GET" : "POST",
    data: body,
    headers: { "x-internal-secret": config.INTERNAL_SERVICE_SECRET },
    timeout: 10000,
    maxRedirects: 0,
  })
  return response.data
}
