import assert from "node:assert/strict"
import { test, after } from "node:test"
Object.assign(process.env, {
  NODE_ENV: "test",
  INTERNAL_SERVICE_SECRET: "runtime-worker-secret",
  TEMPLATE_SERVICE_DB: "postgresql://test:test@127.0.0.1:5432/template_test",
})
const { default: templates } = await import(
  "../../services/template-service/dist/app.js"
)
const { default: email } = await import(
  "../../services/email-service/dist/app.js"
)
const { default: push } = await import(
  "../../services/push-service/dist/app.js"
)
const apps = [templates, email, push]
after(async () => {
  await Promise.all(apps.map(app => app.close()))
})
test("compiled workers serve health and document only real endpoints", async () => {
  for (const app of apps) {
    assert.equal(
      (await app.inject({ method: "GET", url: "/health" })).statusCode,
      200,
    )
    const spec = (await app.inject({ method: "GET", url: "/docs/json" })).json()
    assert.ok(spec.paths["/health"].get)
  }
})
test("direct template access requires service credentials and application identity", async () => {
  const path = "/api/v1/templates/11111111-1111-4111-8111-111111111111"
  assert.equal(
    (await templates.inject({ method: "DELETE", url: path })).statusCode,
    401,
  )
  assert.equal(
    (
      await templates.inject({
        method: "DELETE",
        url: path,
        headers: { "x-internal-secret": "runtime-worker-secret" },
      })
    ).statusCode,
    400,
  )
})
test("template spec describes application scoping and valid versioned paths", async () => {
  const spec = (
    await templates.inject({ method: "GET", url: "/docs/json" })
  ).json()
  const route = spec.paths["/api/v1/templates/{template_identifier}"]
  assert.ok(route.get && route.patch && route.delete)
  assert.deepEqual(route.get.security, [{ "internal-service": [] }])
  assert.ok(
    route.get.parameters.some(
      p => p.in === "header" && p.name === "x-application-id" && p.required,
    ),
  )
  const versioned =
    spec.paths["/api/v1/templates/{template_code}/{version}"].get
  assert.ok(
    versioned.parameters.some(
      p => p.name === "version" && p.schema.type === "integer",
    ),
  )
  assert.ok(
    versioned.parameters.some(p => p.name === "type" && p.in === "query"),
  )
})
