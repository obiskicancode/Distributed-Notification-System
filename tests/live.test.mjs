import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID, randomBytes } from "node:crypto"
import dotenv from "dotenv"
import { NotificationStore } from "../shared/dist/application/store.js"
import { webhook_signature } from "../shared/dist/application/webhook.js"
dotenv.config({ quiet: true })
const enabled = process.env.RUN_LIVE_INTEGRATION === "true"
test(
  "two applications send through their own SMTP settings and receive retried signed webhooks",
  { skip: !enabled, timeout: 120000 },
  async () => {
    const url = new URL(process.env.NOTIFICATION_SERVICE_DB)
    url.hostname = "127.0.0.1"
    process.env.NOTIFICATION_SERVICE_DB = url.toString()
    const store = new NotificationStore()
    await store.initialize()
    const apps = [],
      notification_ids = [],
      keys = [],
      management_keys = [],
      templates = []
    const api = async (key, path, method = "GET", body) => {
      const response = await fetch(`http://127.0.0.1:3000/api/v1${path}`, {
        method,
        headers: {
          "x-api-key": key,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(10000),
      })
      return {
        status: response.status,
        body: response.status === 204 ? null : await response.json(),
      }
    }
    const webhook_secret = randomBytes(32).toString("base64url")
    const run_id = randomUUID()
    try {
      for (const label of ["A", "B"]) {
        const registration = await fetch(
          "http://127.0.0.1:3000/api/v1/applications",
          {
            method: "POST",
            headers: {
              "X-Provisioning-Token": process.env.PROVISIONING_TOKEN,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              name: `live-integration-${label}`,
              rate_limit: 1000,
            }),
          },
        )
        const registrationBody = await registration.json()
        assert.equal(registration.status, 201, JSON.stringify(registrationBody))
        const { application: app, key: management } = registrationBody.data
        apps.push(app.id)
        management_keys.push(management.api_key)
        const issued = await api(
          management.api_key,
          "/applications/me/keys",
          "POST",
          { role: "delivery" },
        )
        assert.equal(issued.status, 201, JSON.stringify(issued.body))
        const key = issued.body.data
        keys.push(key)
        const configured = await api(
          management.api_key,
          "/applications/me/configurations/email",
          "PUT",
          {
            host: "integration-fixture",
            port: 2525,
            secure: false,
            require_tls: false,
            user: "",
            password: "",
            from: `App ${label} <${label.toLowerCase()}@example.test>`,
          },
        )
        assert.equal(configured.status, 200, JSON.stringify(configured.body))
        const hook = await api(
          management.api_key,
          "/applications/me/configurations/webhook",
          "PUT",
          {
            url: "http://integration-fixture:3010/hook",
            secret: webhook_secret,
          },
        )
        assert.equal(hook.status, 200, JSON.stringify(hook.body))
        const created = await api(management.api_key, "/templates/", "POST", {
          name: "welcome",
          type: "EMAIL",
          subject: `Tenant ${label} {{name}}`,
          body: `<p>Application ${label}: {{name}} ({{run_id}})</p>`,
        })
        assert.equal(created.status, 201, JSON.stringify(created.body))
        templates.push(created.body.data.id)
        const input = {
          request_id: `live-${randomUUID()}`,
          notification_type: "email",
          recipient: { email: "recipient@example.test" },
          template_code: "welcome",
          variables: { name: "Ada", run_id },
        }
        const accepted = await api(
          key.api_key,
          "/notifications/send",
          "POST",
          input,
        )
        assert.equal(accepted.status, 202, JSON.stringify(accepted.body))
        notification_ids.push(accepted.body.data.notification_id)
        const repeated = await api(
          key.api_key,
          "/notifications/send",
          "POST",
          input,
        )
        assert.equal(
          repeated.body.data.notification_id,
          accepted.body.data.notification_id,
        )
      }
      assert.equal(
        (await api(keys[1].api_key, `/notifications/${notification_ids[0]}`))
          .status,
        404,
      )
      assert.equal(
        (await api(management_keys[1], `/templates/${templates[0]}`, "DELETE"))
          .status,
        404,
      )
      const deadline = Date.now() + 90000
      let events
      while (Date.now() < deadline) {
        const results = await Promise.all(
          notification_ids.map((id, index) =>
            api(keys[index].api_key, `/notifications/${id}`),
          ),
        )
        events = await (await fetch("http://127.0.0.1:3010/events")).json()
        const hooks = events.webhooks.filter(hook =>
          notification_ids.includes(JSON.parse(hook.body).data.notification_id),
        )
        const [deliveries] = await store.pool.execute(
          "SELECT status FROM webhook_deliveries WHERE application_id IN (?, ?)",
          apps,
        )
        if (
          results.every(r => r.body.data?.status === "sent") &&
          hooks.length >= 4 &&
          deliveries.length === 2 &&
          deliveries.every(row => row.status === "sent")
        )
          break
        await new Promise(resolve => setTimeout(resolve, 1000))
      }
      const messages = events.messages.filter(message =>
        message.includes(run_id),
      )
      assert.equal(
        messages.length,
        2,
        "SMTP must receive exactly one message per application despite webhook retries",
      )
      for (const label of ["A", "B"])
        assert.ok(
          messages.some(
            message =>
              message.includes(`Subject: Tenant ${label} Ada`) &&
              message.includes(`${label.toLowerCase()}@example.test`),
          ),
        )
      for (const id of notification_ids) {
        const hooks = events.webhooks.filter(
          hook => JSON.parse(hook.body).data.notification_id === id,
        )
        assert.equal(
          hooks.length,
          2,
          "Expected a failed webhook followed by a successful retry",
        )
        assert.equal(
          hooks[0].headers["x-notification-event-id"],
          hooks[1].headers["x-notification-event-id"],
        )
        for (const hook of hooks)
          assert.equal(
            hook.headers["x-notification-signature"],
            `v1=${webhook_signature(webhook_secret, hook.headers["x-notification-timestamp"], hook.body)}`,
          )
        const index = notification_ids.indexOf(id),
          status = await api(keys[index].api_key, `/notifications/${id}`)
        assert.equal(status.body.data.status, "sent")
        assert.equal(status.body.data.accepted, 1)
        assert.equal(status.body.data.recipient, undefined)
      }
      assert.equal(
        (
          await api(
            management_keys[0],
            `/applications/me/keys/${keys[0].key_id}`,
            "DELETE",
          )
        ).status,
        204,
      )
      assert.equal(
        (await api(keys[0].api_key, `/notifications/${notification_ids[0]}`))
          .status,
        401,
      )
      const spec = await (await fetch("http://127.0.0.1:3000/docs/json")).json()
      assert.equal(
        spec.components.securitySchemes["application-key"].name,
        "X-API-Key",
      )
      assert.ok(spec.paths["/api/v1/templates/"])
      assert.equal(
        Object.keys(spec.paths).some(path =>
          /\/(auth|users|internal)(\/|$)/.test(path),
        ),
        false,
      )
    } finally {
      const mysql = await import("mysql2/promise")
      const templateURL = new URL(process.env.TEMPLATE_SERVICE_DB)
      templateURL.hostname = "127.0.0.1"
      const templateDB = await mysql.createConnection(templateURL.toString())
      try {
        for (const app of apps)
          await templateDB.execute(
            "DELETE FROM application_templates WHERE application_id=?",
            [app],
          )
      } finally {
        await templateDB.end()
      }
      for (const app of apps) {
        const [events] = await store.pool.execute(
          "SELECT id FROM webhook_deliveries WHERE application_id=?",
          [app],
        )
        for (const event of events)
          await store.pool.execute(
            "DELETE FROM notification_outbox WHERE JSON_UNQUOTE(JSON_EXTRACT(message,'$.event_id'))=?",
            [event.id],
          )
        await store.pool.execute(
          "DELETE FROM webhook_deliveries WHERE application_id=?",
          [app],
        )
        for (const id of notification_ids)
          await store.pool.execute(
            "DELETE FROM notification_outbox WHERE JSON_UNQUOTE(JSON_EXTRACT(message,'$.notification_id'))=?",
            [id],
          )
        await store.pool.execute(
          "DELETE FROM notifications WHERE application_id=?",
          [app],
        )
        await store.pool.execute(
          "DELETE FROM application_keys WHERE application_id=?",
          [app],
        )
        await store.pool.execute(
          "DELETE FROM application_configurations WHERE application_id=?",
          [app],
        )
        await store.pool.execute("DELETE FROM applications WHERE id=?", [app])
      }
      await store.close()
    }
  },
)
