import type {
  OpenAPIObject,
  PathItemObject,
} from "@nestjs/swagger/dist/interfaces/open-api-spec.interface"

const methods = [
  "get",
  "put",
  "post",
  "delete",
  "patch",
  "options",
  "head",
  "trace",
] as const

/**
 * Merges upstream service documents into the gateway document.
 *
 * Only routes the gateway exposes are imported. Component names and `$ref`s
 * are namespaced by service so identically named schemas from different
 * services do not collide, and gateway-supplied authentication headers are
 * removed from documented operations.
 *
 * @param gateway - Base gateway OpenAPI document.
 * @param sources - Upstream service name and document pairs.
 * @returns A merged OpenAPI document.
 */
export function merge_gateway_specs(
  gateway: OpenAPIObject,
  sources: { name: string; document: OpenAPIObject }[],
): OpenAPIObject {
  const result = structuredClone(gateway)
  result.servers = [{ url: "/", description: "API Gateway" }]
  for (const { name, document } of sources) {
    const namespace = name.replace(/-/g, "_")
    const rewrite = (value: unknown): unknown => {
      if (typeof value === "string" && value.startsWith("#/components/")) {
        return value.replace(/^(#\/components\/[^/]+\/)/, `$1${namespace}_`)
      }
      if (Array.isArray(value)) return value.map(rewrite)
      if (value && typeof value === "object") {
        return Object.fromEntries(
          Object.entries(value).map(([key, child]) => [key, rewrite(child)]),
        )
      }
      return value
    }
    const source = rewrite(document) as OpenAPIObject
    for (const [path, pathItem] of Object.entries(source.paths)) {
      if (!/^\/api\/v1\/(templates)(\/|$)/.test(path) || !pathItem) continue
      const item = structuredClone(pathItem)
      delete item.servers
      for (const method of methods) {
        const operation = item[method]
        if (!operation) continue
        operation.security = [{ "application-key": [] }]
        if (!["get", "head"].includes(method))
          operation.responses["403"] ??= {
            description: "Application management key required",
          }
        delete operation.servers
        operation.parameters = operation.parameters?.filter(
          parameter =>
            !(
              "name" in parameter &&
              parameter.in === "header" &&
              ["x-application-id", "x-internal-secret"].includes(
                parameter.name.toLowerCase(),
              )
            ),
        )
        if (operation.operationId)
          operation.operationId = `${namespace}_${operation.operationId}`
        operation.responses["429"] ??= { description: "Too many requests" }
        operation.responses["401"] ??= {
          description: "Missing or invalid application API key",
        }
      }
      item.parameters = item.parameters?.filter(
        parameter =>
          !(
            "name" in parameter &&
            parameter.in === "header" &&
            ["x-application-id", "x-internal-secret"].includes(
              parameter.name.toLowerCase(),
            )
          ),
      )
      result.paths[path] = { ...item, ...result.paths[path] } as PathItemObject
    }
    for (const [section, entries] of Object.entries(source.components ?? {})) {
      if (section === "securitySchemes") continue
      const components = (result.components ??= {}) as Record<
        string,
        Record<string, unknown>
      >
      const target = (components[section] ??= {})
      for (const [key, value] of Object.entries(
        entries as Record<string, unknown>,
      ))
        target[`${namespace}_${key}`] = value
    }
    result.tags = [
      ...new Map(
        [...(result.tags ?? []), ...(source.tags ?? [])].map(tag => [
          tag.name,
          tag,
        ]),
      ).values(),
    ]
  }
  return result
}
