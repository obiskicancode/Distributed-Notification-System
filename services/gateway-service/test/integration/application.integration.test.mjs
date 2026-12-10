import { createRequire } from "node:module"
const require = createRequire(import.meta.url)
import assert from "node:assert/strict"
import { test } from "node:test"
import { generateKeyPairSync, randomUUID, randomBytes } from "node:crypto"
import { create_test_store } from "../support/persistence.mjs"
const {
  activation_message,
  activation_context,
  sign_proof,
  decrypt_key,
} = require("@dns/runtime/http/credential-proof")
const { payload_hash } = require("../../src/common/security/crypto.ts")
const { config } = require("@dns/runtime/config")
const enabled = Boolean(process.env.TEST_NOTIFICATION_SERVICE_DB)

test(
  "durable application isolation, credentials, idempotency, outbox and partial retries",
  { skip: !enabled },
  async () => {
    config.NOTIFICATION_SERVICE_DB = process.env.TEST_NOTIFICATION_SERVICE_DB
    config.APPLICATION_ENCRYPTION_KEY = randomBytes(32).toString("base64")
    const store = create_test_store()
    await store.initialize()
    await store.initialize()
    const apps = [],
      notifications = [],
      events = []
    try {
      const a = await store.create_application("integration-A"),
        b = await store.create_application("integration-B")
      apps.push(a.id, b.id)
      const keyA = await store.issue_key(a.id),
        keyB = await store.issue_key(b.id)
      assert.equal((await store.authenticate(keyA.api_key)).id, a.id)
      await assert.rejects(
        store.authenticate(keyA.api_key + "x"),
        e => e.status === 401,
      )
      const configA = await store.configure(a.id, "email", {
        password: "private-A",
      })
      const configB = await store.configure(b.id, "email", {
        password: "private-B",
      })
      assert.equal(
        (await store.configuration(configA.config_id, a.id, "email")).password,
        "private-A",
      )
      await assert.rejects(
        store.configuration(configB.config_id, a.id, "email"),
        e => e.status === 404,
      )
      const { rows: cipher } = await store.pool.query(
        "SELECT ciphertext FROM application_configurations WHERE id=$1",
        [configA.config_id],
      )
      assert.ok(!cipher[0].ciphertext.includes("private-A"))
      const template = {
        id: randomUUID(),
        name: "welcome",
        version: 1,
        subject: "Hello {{name}}",
        body: "Hello",
      }
      const input = {
        request_id: randomUUID(),
        notification_type: "email",
        from: "Orders <orders@example.com>",
        recipient: { email: "test@example.com" },
        template_code: "welcome",
        variables: { name: "Ada" },
      }
      const hash = payload_hash(input)
      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          store.enqueue(a.id, input, hash, template, configA.config_id),
        ),
      )
      notifications.push(results[0].notification_id)
      assert.equal(
        new Set(results.map(result => result.notification_id)).size,
        1,
      )
      const other = await store.enqueue(
        b.id,
        input,
        hash,
        template,
        configB.config_id,
      )
      notifications.push(other.notification_id)
      assert.notEqual(other.notification_id, results[0].notification_id)
      await assert.rejects(
        store.get_notification(other.notification_id, a.id),
        e => e.status === 404,
      )
      await assert.rejects(
        store.existing(
          a.id,
          input,
          payload_hash({ ...input, variables: { name: "Bob" } }),
        ),
        e => e.status === 409,
      )
      const [claimsA, claimsB] = await Promise.all([
        store.claim_outbox(),
        store.claim_outbox(),
      ])
      const all = [...claimsA, ...claimsB]
      assert.equal(new Set(all.map(row => row.id)).size, all.length)
      assert.equal(all.filter(row => row.kind === "notification").length, 2)
      const item = all.find(
        row => row.message.notification_id === results[0].notification_id,
      )
      await store.mark_published(item.id, randomUUID())
      const { rows: unpublished } = await store.pool.query(
        "SELECT published_at FROM notification_outbox WHERE id=$1",
        [item.id],
      )
      assert.equal(unpublished[0].published_at, null)
      const claim = await store.claim_delivery(item.message)
      assert.equal(claim.state, "claimed")
      assert.equal(claim.task.from, input.from)
      assert.equal((await store.claim_delivery(item.message)).state, "busy")
      await store.configure(a.id, "email", { password: "rotated-A" })
      assert.equal(claim.task.provider_config_id, configA.config_id)
      await store.configure(a.id, "webhook", {
        url: "https://example.com/hook",
        secret: "s".repeat(32),
      })
      const finish = {
        delivery_id: item.message.delivery_id,
        attempt_id: claim.task.attempt_id,
        accepted: 1,
      }
      assert.deepEqual(
        await store.finish_delivery(item.message.notification_id, finish),
        { retry: false },
      )
      assert.deepEqual(
        await store.finish_delivery(item.message.notification_id, finish),
        { retry: false },
      )
      assert.equal(
        (await store.get_notification(item.message.notification_id, a.id))
          .accepted,
        1,
      )
      const { rows: webhooks } = await store.pool.query(
        "SELECT id FROM webhook_deliveries WHERE notification_id=$1",
        [item.message.notification_id],
      )
      assert.equal(webhooks.length, 1)
      events.push(webhooks[0].id)
      const eventId = webhooks[0].id
      await store.webhook_result(eventId, 8, false, "Endpoint offline")
      await assert.rejects(
        store.retry_webhook(b.id, eventId),
        error => error.status === 404,
      )
      const redrive = await store.retry_webhook(a.id, eventId)
      assert.equal(redrive.generation, 2)
      await store.webhook_result(eventId, 8, false, "Stale old attempt", 1)
      assert.equal((await store.webhook(eventId)).status, "pending")
      await store.webhook_result(eventId, 1, true, undefined, 2)
      assert.equal((await store.webhook(eventId)).status, "sent")
      await assert.rejects(
        store.retry_webhook(a.id, eventId),
        error => error.status === 409,
      )
      const signing = generateKeyPairSync("ed25519", {
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
        publicKeyEncoding: { type: "spki", format: "pem" },
      })
      const encryption = generateKeyPairSync("x25519", {
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
        publicKeyEncoding: { type: "spki", format: "pem" },
      })
      const registered = await store.register_application(
        "http-management-registration",
        42,
        {
          signing_public_key: signing.publicKey,
          encryption_public_key: encryption.publicKey,
        },
        { type: "operator", id: "test-operator" },
      )
      const grant = registered.activation
      const activated = await store.activate_application(
        grant.application_id,
        grant.activation_token,
        sign_proof(
          activation_message(
            grant.application_id,
            grant.activation_id,
            grant.activation_token,
            grant.challenge,
          ),
          signing.privateKey,
        ),
      )
      const managementKey = decrypt_key(
        activated.encrypted_key,
        encryption.privateKey,
        activation_context(grant.application_id, grant.activation_id),
      )
      apps.push(registered.application.id)
      assert.equal(
        (await store.authenticate(managementKey.api_key)).key_role,
        "management",
      )
      assert.equal(
        (await store.authenticate(keyA.api_key)).key_role,
        "delivery",
      )
      const metadata = await store.keys(a.id)
      assert.ok(metadata.items.length > 0)
      assert.ok(!JSON.stringify(metadata).includes("secret_hash"))
      assert.ok(!JSON.stringify(metadata).includes(keyA.api_key))
      await assert.rejects(
        store.revoke_application_key(a.id, keyB.key_id),
        error => error.status === 404,
      )
      assert.ok(
        !JSON.stringify(
          await store.configuration_summary(a.id, "email"),
        ).includes("rotated-A"),
      )
      assert.equal(
        (await store.notification_page(a.id)).items.every(
          item => item.application_id === a.id,
        ),
        true,
      )
      const { rows: cleared } = await store.pool.query(
        "SELECT payload FROM notifications WHERE id=$1",
        [item.message.notification_id],
      )
      assert.equal(cleared[0].payload, null)
      const pushConfig = await store.configure(a.id, "push", {
        project_id: "test",
      })
      const pushInput = {
        ...input,
        request_id: randomUUID(),
        notification_type: "push",
        recipient: { push_tokens: ["good", "bad"] },
      }
      const push = await store.enqueue(
        a.id,
        pushInput,
        payload_hash(pushInput),
        template,
        pushConfig.config_id,
      )
      notifications.push(push.notification_id)
      const { rows: pushRow } = await store.pool.query(
        "SELECT delivery_id FROM notifications WHERE id=$1",
        [push.notification_id],
      )
      const message = {
        schema_version: 2,
        notification_id: push.notification_id,
        delivery_id: pushRow[0].delivery_id,
        notification_type: "push",
      }
      let job = await store.claim_delivery(message)
      const partial = {
        delivery_id: message.delivery_id,
        attempt_id: job.task.attempt_id,
        accepted: 1,
        failed_tokens: ["bad"],
        error: "One failed",
      }
      assert.deepEqual(
        await store.finish_delivery(push.notification_id, partial),
        { retry: true },
      )
      assert.deepEqual(
        await store.finish_delivery(push.notification_id, partial),
        { retry: true },
      )
      for (let attempt = 2; attempt <= 4; attempt++) {
        job = await store.claim_delivery(message)
        assert.deepEqual(job.task.recipient.push_tokens, ["bad"])
        await store.finish_delivery(push.notification_id, {
          delivery_id: message.delivery_id,
          attempt_id: job.task.attempt_id,
          accepted: 0,
          failed_tokens: ["bad"],
          error: "Rejected",
        })
      }
      for (const [status, channel] of [
        [undefined, undefined],
        ["partially_sent", undefined],
        [undefined, "push"],
        ["partially_sent", "push"],
      ]) {
        const page = await store.notification_page(a.id, 25, 0, status, channel)
        assert.equal(typeof page.pagination.total, "number")
        assert.ok(
          page.items.some(n => n.notification_id === push.notification_id),
        )
        assert.ok(
          page.items.every(
            n =>
              (!status || n.status === status) &&
              (!channel || n.notification_type === channel),
          ),
        )
      }
      assert.equal(
        typeof (await store.application_page()).pagination.total,
        "number",
      )
      assert.equal(typeof (await store.keys(a.id)).pagination.total, "number")
      assert.equal(
        typeof (await store.webhook_page(a.id)).pagination.total,
        "number",
      )
      const final = await store.get_notification(push.notification_id, a.id)
      assert.equal(final.status, "partially_sent")
      assert.equal(final.accepted, 1)
      assert.equal(final.attempts, 4)
      await store.revoke_key(keyA.key_id)
      await assert.rejects(
        store.authenticate(keyA.api_key),
        e => e.status === 401,
      )
      assert.equal((await store.authenticate(keyB.api_key)).id, b.id)
      await store.set_enabled(b.id, false)
      await assert.rejects(
        store.authenticate(keyB.api_key),
        e => e.status === 401,
      )
      const restarted = create_test_store()
      try {
        assert.equal(
          (await restarted.get_notification(push.notification_id, a.id)).status,
          "partially_sent",
        )
      } finally {
        await restarted.close()
      }
    } finally {
      for (const app of apps) {
        const { rows } = await store.pool.query(
          "SELECT id FROM webhook_deliveries WHERE application_id=$1",
          [app],
        )
        events.push(...rows.map(row => row.id))
        for (const event of events)
          await store.pool.query(
            "DELETE FROM notification_outbox WHERE message->>'event_id'=$1",
            [event],
          )
        await store.pool.query(
          "DELETE FROM webhook_deliveries WHERE application_id=$1",
          [app],
        )
        for (const id of notifications)
          await store.pool.query(
            "DELETE FROM notification_outbox WHERE message->>'notification_id'=$1",
            [id],
          )
        await store.pool.query(
          "DELETE FROM notifications WHERE application_id=$1",
          [app],
        )
        await store.pool.query(
          "DELETE FROM application_keys WHERE application_id=$1",
          [app],
        )
        await store.pool.query(
          "DELETE FROM application_configurations WHERE application_id=$1",
          [app],
        )
        await store.pool.query(
          "DELETE FROM application_activations WHERE application_id=$1",
          [app],
        )
        await store.pool.query(
          "DELETE FROM credential_audit_events WHERE application_id=$1",
          [app],
        )
        await store.pool.query("DELETE FROM applications WHERE id=$1", [app])
      }
      await store.close()
    }
  },
)
