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

// Import only routes exposed by the gateway. Namespace components and references
// so two services can define a schema with the same name without overwriting it.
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
      if (!/^\/api\/v1\/(auth|users|templates)(\/|$)/.test(path) || !pathItem)
        continue
      const item = structuredClone(pathItem)
      delete item.servers
      for (const method of methods) {
        const operation = item[method]
        if (!operation) continue
        const isPublic = path.startsWith("/api/v1/auth/")
        operation.security = isPublic ? [] : [{ "JWT-auth": [] }]
        delete operation.servers
        // These are supplied by the gateway after authenticating the caller.
        operation.parameters = operation.parameters?.filter(
          parameter =>
            !(
              "name" in parameter &&
              parameter.in === "header" &&
              ["x-user-id", "x-internal-secret"].includes(
                parameter.name.toLowerCase(),
              )
            ),
        )
        if (operation.operationId)
          operation.operationId = `${namespace}_${operation.operationId}`
        operation.responses["429"] ??= { description: "Too many requests" }
        if (!isPublic)
          operation.responses["401"] ??= {
            description: "Missing or invalid access token",
          }
      }
      item.parameters = item.parameters?.filter(
        parameter =>
          !(
            "name" in parameter &&
            parameter.in === "header" &&
            ["x-user-id", "x-internal-secret"].includes(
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
