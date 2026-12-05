import axios from "axios"
import type { Channel, TemplateSnapshot } from "../application/contracts.js"
import { config } from "../config/index.js"
import discover_service from "../utils/discover_service.js"
/**
 * Resolves a template version from the template service for an application.
 *
 * @param code - Template name (`template_code`).
 * @param application_id - Application that owns the template.
 * @param channel - Delivery channel used to select the template type.
 * @param version - Specific version to fetch; defaults to the latest.
 * @returns The pinned template snapshot.
 */
export async function fetch_template(
  code: string,
  application_id: string,
  channel: Channel,
  version?: number,
): Promise<TemplateSnapshot> {
  const service = await discover_service(config.TEMPLATE_SERVICE)
  const host = config.SERVICE_DISCOVERY_USE_LOCALHOST
    ? "localhost"
    : service.ServiceAddress || service.Address
  const suffix = version === undefined ? "" : `/${version}`
  const response = await axios.get<{ data: TemplateSnapshot }>(
    `http://${host}:${service.ServicePort}/api/v1/templates/${encodeURIComponent(code)}${suffix}`,
    {
      params: { type: channel.toUpperCase() },
      headers: {
        "x-internal-secret": config.INTERNAL_SERVICE_SECRET,
        "x-application-id": application_id,
      },
      timeout: 5000,
    },
  )
  return response.data.data
}
