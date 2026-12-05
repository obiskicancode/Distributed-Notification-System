import assert from "node:assert/strict"
import { test, after } from "node:test"

Object.assign(process.env, {
  NODE_ENV: "test",
  JWT_ACCESS_SECRET: "runtime-access-secret",
  JWT_REFRESH_SECRET: "runtime-refresh-secret",
  JWT_ACCESS_SECRET_EXPIRES_IN: "15m",
  JWT_REFRESH_SECRET_EXPIRES_IN: "7d",
  INTERNAL_SERVICE_SECRET: "runtime-internal-secret",
  USER_SERVICE_DB: "mysql://test:test@127.0.0.1:3306/user_test",
  TEMPLATE_SERVICE_DB: "mysql://test:test@127.0.0.1:3306/template_test",
})

const { default: users } = await import("../services/user-service/dist/app.js")
const { default: templates } = await import(
  "../services/template-service/dist/app.js"
)
const { default: email } = await import("../services/email-service/dist/app.js")
const { default: push } = await import("../services/push-service/dist/app.js")
const apps = [users, templates, email, push]
after(async () => {
  await Promise.all(apps.map(app => app.close()))
})

test("all four compiled worker apps load and serve health checks", async () => {
  for (const app of apps) {
    const response = await app.inject({ method: "GET", url: "/health" })
    assert.equal(response.statusCode, 200)
  }
})

test("a forged user header cannot access user data", async () => {
  const response = await users.inject({
    method: "GET",
    url: "/api/v1/users",
    headers: { "x-user-id": "11111111-1111-4111-8111-111111111111" },
  })
  assert.equal(response.statusCode, 401)
})

test("direct template writes require service authentication", async () => {
  const response = await templates.inject({
    method: "DELETE",
    url: "/api/v1/templates/11111111-1111-4111-8111-111111111111",
  })
  assert.equal(response.statusCode, 401)
})

test("email changes accept unused addresses and reject another account's address", async () => {
  const { UserDataSource } = await import(
    "../services/user-service/dist/config/datasource.js"
  )
  const { User } = await import(
    "../services/user-service/dist/entities/user-entity.js"
  )
  const { UserModel } = await import(
    "../services/user-service/dist/models/user.model.js"
  )
  const repository = UserDataSource.getRepository(User)
  const find = repository.findOne
  const update = repository.update
  const writes = []
  try {
    repository.findOne = async () => null
    repository.update = async (id, data) => {
      writes.push({ id, data })
      return { affected: 1 }
    }
    const model = new UserModel()
    await model.update_user({ email: "new@example.com" }, "owner")
    assert.deepEqual(writes, [
      { id: "owner", data: { email: "new@example.com" } },
    ])
    repository.findOne = async () => ({ id: "other" })
    await assert.rejects(
      model.update_user({ email: "used@example.com" }, "owner"),
      error => error.status_code === 409,
    )
    assert.equal(writes.length, 1)
  } finally {
    repository.findOne = find
    repository.update = update
  }
})

test("worker OpenAPI specs include health checks and describe direct-service authentication", async () => {
  for (const app of apps) {
    const response = await app.inject({ method: "GET", url: "/docs/json" })
    assert.equal(response.statusCode, 200)
    const spec = response.json()
    assert.ok(spec.paths["/health"].get)
    assert.deepEqual(spec.paths["/health"].get.security ?? [], [])
  }
  const userSpec = (
    await users.inject({ method: "GET", url: "/docs/json" })
  ).json()
  assert.deepEqual(userSpec.paths["/api/v1/auth/login"].post.security, [])
  const user = userSpec.paths["/api/v1/users/"].get
  assert.deepEqual(user.security, [{ "internal-service": [] }])
  assert.ok(user.parameters.some(p => p.name === "x-user-id" && p.required))
  assert.equal(
    userSpec.components.securitySchemes["internal-service"].name,
    "x-internal-secret",
  )
  const templateSpec = (
    await templates.inject({ method: "GET", url: "/docs/json" })
  ).json()
  const versioned =
    templateSpec.paths["/api/v1/templates/{template_code}/{version}"].get
  const item = templateSpec.paths["/api/v1/templates/{template_identifier}"]
  assert.ok(item.get && item.patch && item.delete)
  assert.equal(templateSpec.paths["/api/v1/templates/{template_id}"], undefined)
  assert.equal(templateSpec.paths["/api/v1/templates/{template_code}"], undefined)
  assert.deepEqual(versioned.security, [{ "internal-service": [] }])
  assert.ok(
    versioned.parameters.some(
      p => p.name === "version" && p.required && p.schema.type === "integer",
    ),
  )
  assert.ok(
    versioned.parameters.some(p => p.name === "template_code" && p.required),
  )
})
