import { createRequire } from "node:module"
import { test } from "node:test"
import assert from "node:assert/strict"
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto"
import { create_test_store } from "../support/persistence.mjs"
const require = createRequire(import.meta.url)
const { config } = require("@dns/runtime/config")
const {
  activation_context,
  activation_message,
  decrypt_key,
  sign_proof,
} = require("@dns/runtime/http/credential-proof")
const pair = type =>
  generateKeyPairSync(type, {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  })
const operator = {
  type: "operator",
  id: "integration-operator",
  request_id: "credential-test",
  ip: "127.0.0.1",
}

test(
  "single-use proof-bound activation, key rotation/revocation/expiry, audit and nonce concurrency",
  { skip: !process.env.TEST_NOTIFICATION_SERVICE_DB },
  async () => {
    config.NOTIFICATION_SERVICE_DB = process.env.TEST_NOTIFICATION_SERVICE_DB
    config.APPLICATION_ENCRYPTION_KEY = randomBytes(32).toString("base64")
    const store = create_test_store(),
      apps = []
    await store.initialize()
    const signing = pair("ed25519"),
      encryption = pair("x25519"),
      attacker = pair("ed25519")
    const publicKeys = {
      signing_public_key: signing.publicKey,
      encryption_public_key: encryption.publicKey,
    }
    const proof = grant =>
      sign_proof(
        activation_message(
          grant.application_id,
          grant.activation_id,
          grant.activation_token,
          grant.challenge,
        ),
        signing.privateKey,
      )
    const redeem = grant =>
      store.activate_application(
        grant.application_id,
        grant.activation_token,
        proof(grant),
        { ip: "127.0.0.1", request_id: "activation-test" },
      )
    const open = (grant, response) =>
      decrypt_key(
        response.encrypted_key,
        encryption.privateKey,
        activation_context(grant.application_id, grant.activation_id),
      )
    try {
      const pending = await store.register_application(
        "secure-activation",
        100,
        publicKeys,
        operator,
      )
      const app = pending.application.id,
        grant = pending.activation
      apps.push(app)
      const foreign = await store.create_application("foreign-tenant")
      apps.push(foreign.id)
      assert.equal(
        (await store.application_details(app)).activation_required,
        true,
      )
      await assert.rejects(store.issue_key(app), e => e.status === 404)
      const fake = sign_proof(
        activation_message(
          app,
          grant.activation_id,
          grant.activation_token,
          grant.challenge,
        ),
        attacker.privateKey,
      )
      await assert.rejects(
        store.activate_application(app, grant.activation_token, fake),
        e => e.status === 401,
      )
      await assert.rejects(
        store.activate_application(
          foreign.id,
          grant.activation_token,
          proof(grant),
        ),
        e => e.status === 401,
      )
      const concurrent = await Promise.allSettled([
        redeem(grant),
        redeem(grant),
      ])
      assert.equal(concurrent.filter(r => r.status === "fulfilled").length, 1)
      assert.equal(concurrent.filter(r => r.status === "rejected").length, 1)
      const response = concurrent.find(r => r.status === "fulfilled").value
      const management = open(grant, response)
      assert.ok(!JSON.stringify(response).includes(management.api_key))
      assert.equal(
        (await store.authenticate(management.api_key)).key_role,
        "management",
      )
      assert.equal(
        (await store.application_details(app)).activation_required,
        false,
      )
      await assert.rejects(redeem(grant), e => e.status === 401)
      const restarted = create_test_store()
      try {
        await restarted.initialize()
        await assert.rejects(
          restarted.activate_application(
            app,
            grant.activation_token,
            proof(grant),
          ),
          e => e.status === 401,
        )
      } finally {
        await restarted.close()
      }
      const actor = {
        type: "key",
        id: management.key_id,
        request_id: "management-test",
        ip: "127.0.0.1",
      }
      const delivery = await store.issue_key(app, "delivery", actor)
      // If the lifecycle audit fails, neither replacement issuance nor old-key revocation may commit.
      const auditGuard = `credential_test_${app.replace(/-/g, "")}`
      const countBefore = (await store.keys(app)).pagination.total
      try {
        await store.pool
          .query(`CREATE FUNCTION ${auditGuard}() RETURNS trigger AS $$
        BEGIN IF NEW.application_id='${app}'::uuid AND NEW.event='key.rotated' THEN
          RAISE EXCEPTION 'test audit unavailable'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`)
        await store.pool.query(
          `CREATE TRIGGER ${auditGuard} BEFORE INSERT ON credential_audit_events FOR EACH ROW EXECUTE FUNCTION ${auditGuard}()`,
        )
        await assert.rejects(
          store.rotate_key(app, delivery.key_id, actor),
          e => e.code === "P0001",
        )
        assert.equal((await store.keys(app)).pagination.total, countBefore)
        assert.equal(
          (await store.authenticate(delivery.api_key)).key_role,
          "delivery",
        )
      } finally {
        await store.pool.query(
          `DROP TRIGGER IF EXISTS ${auditGuard} ON credential_audit_events`,
        )
        await store.pool.query(`DROP FUNCTION IF EXISTS ${auditGuard}()`)
      }
      const rotations = await Promise.allSettled([
        store.rotate_key(app, delivery.key_id, actor),
        store.rotate_key(app, delivery.key_id, actor),
      ])
      assert.equal(rotations.filter(r => r.status === "fulfilled").length, 1)
      assert.equal(rotations.filter(r => r.status === "rejected").length, 1)
      const rotated = rotations.find(r => r.status === "fulfilled").value
      assert.equal(rotated.role, "delivery")
      await assert.rejects(
        store.authenticate(delivery.api_key),
        e => e.status === 401,
      )
      assert.equal(
        (await store.authenticate(rotated.api_key)).key_role,
        "delivery",
      )
      await assert.rejects(
        store.rotate_key(foreign.id, rotated.key_id, actor),
        e => e.status === 403,
      )
      await assert.rejects(
        store.rotate_key(app, rotated.key_id, {
          type: "key",
          id: rotated.key_id,
        }),
        e => e.status === 403,
      )
      const rotatedManagement = await store.rotate_key(
        app,
        management.key_id,
        actor,
      )
      assert.equal(rotatedManagement.role, "management")
      await assert.rejects(
        store.issue_key(app, "management", actor),
        e => e.status === 403,
      )
      await assert.rejects(
        store.authenticate(management.api_key),
        e => e.status === 401,
      )
      const newActor = { ...actor, id: rotatedManagement.key_id }
      const metadata = await store.keys(app)
      assert.ok(
        metadata.items.find(k => k.key_id === management.key_id).replaced_by ===
          rotatedManagement.key_id,
      )
      assert.ok(
        metadata.items.find(k => k.key_id === rotated.key_id).last_used_at,
      )
      await store.revoke_application_key(app, rotated.key_id, newActor)
      await assert.rejects(
        store.authenticate(rotated.api_key),
        e => e.status === 401,
      )
      const expiring = await store.issue_key(app, "delivery", newActor, 1)
      await store.pool.query(
        "UPDATE application_keys SET expires_at=CURRENT_TIMESTAMP - INTERVAL '1 second' WHERE id=$1",
        [expiring.key_id],
      )
      await assert.rejects(
        store.authenticate(expiring.api_key),
        e => e.status === 401,
      )
      const expired = await store.issue_activation(app, publicKeys, operator)
      await store.pool.query(
        "UPDATE application_activations SET expires_at=CURRENT_TIMESTAMP - INTERVAL '1 second' WHERE id=$1",
        [expired.activation_id],
      )
      await assert.rejects(redeem(expired), e => e.status === 401)
      const revoked = await store.issue_activation(app, publicKeys, operator)
      await store.revoke_activation(app, revoked.activation_id, operator)
      await assert.rejects(redeem(revoked), e => e.status === 401)
      const superseded = await store.issue_activation(app, publicKeys, operator)
      const recovery = await store.issue_activation(app, publicKeys, operator)
      await assert.rejects(redeem(superseded), e => e.status === 401)
      const recovered = open(recovery, await redeem(recovery))
      assert.equal(
        (await store.authenticate(recovered.api_key)).key_role,
        "management",
      )
      await store.revoke_all_keys(app, operator)
      await assert.rejects(
        store.authenticate(recovered.api_key),
        e => e.status === 401,
      )
      await assert.rejects(
        store.authenticate(rotatedManagement.api_key),
        e => e.status === 401,
      )
      assert.equal(
        await store.claim_operator_nonce(randomUUID(), "1000000000"),
        false,
      )
      const nonce = randomUUID()
      const claims = await Promise.all([
        store.claim_operator_nonce(nonce),
        store.claim_operator_nonce(nonce),
      ])
      assert.equal(claims.filter(Boolean).length, 1)
      const trail = await store.audit_page(app, 100, 0)
      for (const event of [
        "activation.issued",
        "activation.rejected",
        "activation.consumed",
        "activation.revoked",
        "key.issued",
        "key.rotated",
        "key.revoked",
        "key.authenticated",
        "key.authentication_failed",
      ])
        assert.ok(
          trail.items.some(item => item.event === event),
          `missing audit event ${event}`,
        )
      const serialized = JSON.stringify(trail)
      for (const secret of [
        management.api_key,
        grant.activation_token,
        proof(grant),
        signing.privateKey,
        encryption.privateKey,
      ])
        assert.ok(!serialized.includes(secret))
      assert.ok(
        trail.items.some(
          e => e.actor_id === management.key_id && e.event === "key.rotated",
        ),
      )
      assert.ok(
        !(await store.audit_page(foreign.id)).items.some(
          e => e.application_id === app,
        ),
      )
    } finally {
      for (const app of apps) {
        await store.pool.query(
          "DELETE FROM application_activations WHERE application_id=$1",
          [app],
        )
        await store.pool.query(
          "DELETE FROM application_keys WHERE application_id=$1",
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
