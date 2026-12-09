import assert from "node:assert/strict"
import { test } from "node:test"
import { createServer } from "node:http"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { mkdtemp, readFile, writeFile, stat, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { randomBytes, randomUUID } from "node:crypto"
import {
  activation_context,
  activation_message,
  encrypt_key,
  operator_message,
  verify_proof,
} from "@dns/runtime/http/credential-proof"

const execute = promisify(execFile)
const root = resolve(import.meta.dirname, "../..")
const make_key = role => {
  const key_id = randomUUID()
  return {
    key_id,
    api_key: `dns_${key_id}.${randomBytes(32).toString("base64url")}`,
    role,
    expires_at: "2030-01-01T00:00:00.000Z",
  }
}

test(
  "CLI uses explicit files and URLs for real HTTP signing, activation and key management",
  { timeout: 60000 },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "dns-cli-"))
    const operatorPrivate = join(directory, "operator.pem"),
      operatorPublic = join(directory, "operator.pub.pem")
    const clientPrivate = join(directory, "orders-private.json"),
      clientPublic = join(directory, "orders-public.json")
    const grantFile = join(directory, "activation.json"),
      managementFile = join(directory, "management.json")
    const deliveryFile = join(directory, "delivery.json"),
      rotatedFile = join(directory, "rotated.json")
    const management = make_key("management"),
      delivery = make_key("delivery"),
      replacement = make_key("management")
    const app = randomUUID(),
      activation = randomUUID()
    const grant = {
      application_id: app,
      activation_id: activation,
      activation_token: `act_${activation}.${randomBytes(32).toString("base64url")}`,
      challenge: randomBytes(32).toString("base64url"),
    }
    let server,
      origin,
      currentManagement = management.api_key
    const requests = [],
      nonces = new Set()
    const cli = (args, extra = {}) =>
      execute(process.execPath, ["scripts/application.mjs", ...args], {
        cwd: root,
        env: {
          ...process.env,
          NOTIFICATION_API_URL: "http://127.0.0.1:1",
          OPERATOR_PRIVATE_KEY_FILE: operatorPrivate,
          APPLICATION_MANAGEMENT_KEY: management.api_key,
          ...extra,
        },
      })
    const read_json = async path => JSON.parse(await readFile(path, "utf8"))
    try {
      assert.match((await cli(["--help"])).stdout, /--management-key-file/)
      await cli(["operator-keygen", operatorPrivate, operatorPublic])
      await cli(["client-keygen", clientPrivate, clientPublic])
      for (const path of [operatorPrivate, clientPrivate])
        assert.equal((await stat(path)).mode & 0o777, 0o600)
      await assert.rejects(
        cli(["operator-keygen", operatorPrivate, operatorPublic]),
        error => error.stderr.includes("EEXIST"),
      )
      const abandoned = join(directory, "unwritten-private.pem")
      await assert.rejects(
        cli(["operator-keygen", abandoned, operatorPublic]),
        error => error.stderr.includes("EEXIST"),
      )
      await assert.rejects(stat(abandoned), error => error.code === "ENOENT")
      const publicKeys = await read_json(clientPublic),
        operatorPem = await readFile(operatorPublic, "utf8")
      await writeFile(
        clientPublic,
        JSON.stringify({
          ...publicKeys,
          name: "client-selected-name",
          rate_limit: 999999,
        }),
      )

      server = createServer(async (request, response) => {
        try {
          let text = ""
          for await (const chunk of request) text += chunk.toString()
          const body = text ? JSON.parse(text) : undefined
          requests.push({ method: request.method, target: request.url, body })
          const operatorRequest =
            request.url === "/api/v1/applications" ||
            request.url ===
              "/api/v1/applications/audit-events?limit=100&offset=0"
          if (operatorRequest) {
            const nonce = request.headers["x-operator-nonce"],
              timestamp = request.headers["x-operator-timestamp"]
            assert.ok(!nonces.has(nonce))
            nonces.add(nonce)
            assert.ok(
              verify_proof(
                operator_message(
                  request.method,
                  request.url,
                  timestamp,
                  nonce,
                  body,
                ),
                request.headers["x-operator-signature"],
                operatorPem,
              ),
            )
            assert.ok(Math.abs(Date.now() / 1000 - Number(timestamp)) < 60)
          } else if (!request.url.endsWith("/activate"))
            assert.equal(request.headers["x-api-key"], currentManagement)
          let data,
            status = 200
          if (
            request.method === "POST" &&
            request.url === "/api/v1/applications"
          ) {
            assert.equal(body.name, "Orders")
            assert.equal(body.rate_limit, 42)
            assert.deepEqual(
              {
                signing_public_key: body.signing_public_key,
                encryption_public_key: body.encryption_public_key,
              },
              publicKeys,
            )
            data = { application: { id: app }, activation: grant }
            status = 201
          } else if (request.url === `/api/v1/applications/${app}/activate`) {
            assert.equal(body.activation_token, grant.activation_token)
            assert.ok(
              verify_proof(
                activation_message(
                  app,
                  activation,
                  grant.activation_token,
                  grant.challenge,
                ),
                body.signature,
                publicKeys.signing_public_key,
              ),
            )
            data = {
              application_id: app,
              activation_id: activation,
              encrypted_key: encrypt_key(
                management,
                publicKeys.encryption_public_key,
                activation_context(app, activation),
              ),
            }
            status = 201
          } else if (
            request.method === "POST" &&
            request.url === "/api/v1/applications/me/keys"
          ) {
            assert.deepEqual(body, { role: "delivery", expires_in_days: 30 })
            data = delivery
            status = 201
          } else if (
            request.url ===
            `/api/v1/applications/me/keys/${management.key_id}/rotate`
          ) {
            assert.deepEqual(body, { expires_in_days: 45 })
            currentManagement = replacement.api_key
            data = replacement
            status = 201
          } else if (
            request.url === "/api/v1/applications/me/audit-events" ||
            request.url.startsWith("/api/v1/applications/audit-events?")
          ) {
            data = { items: [], pagination: { limit: 25, offset: 0, total: 0 } }
          } else if (
            request.method === "DELETE" &&
            request.url === `/api/v1/applications/me/keys/${delivery.key_id}`
          ) {
            response.writeHead(204)
            response.end()
            return
          } else throw new Error("Unexpected CLI request")
          response.writeHead(status, { "content-type": "application/json" })
          response.end(JSON.stringify({ success: true, data }))
        } catch (error) {
          response.writeHead(500, { "content-type": "application/json" })
          response.end(JSON.stringify({ message: error.message }))
        }
      })
      await new Promise(resolve => server.listen(0, "127.0.0.1", resolve))
      origin = `http://127.0.0.1:${server.address().port}`
      const op = ["--url", origin, "--operator-key", operatorPrivate]
      await assert.rejects(cli(["list"]), error =>
        error.stderr.includes("--url"),
      )
      await assert.rejects(cli(["list", "--url", origin]), error =>
        error.stderr.includes("--operator-key"),
      )
      await assert.rejects(cli(["key", "delivery", "--url", origin]), error =>
        error.stderr.includes("--management-key-file"),
      )
      assert.equal(
        requests.length,
        0,
        "retired environment credentials must never contact a server",
      )

      const created = await cli([
        "create",
        "Orders",
        clientPublic,
        "42",
        ...op,
        "--output",
        grantFile,
      ])
      assert.ok(!created.stdout.includes(grant.activation_token))
      assert.equal(
        (await read_json(grantFile)).data.activation.activation_id,
        activation,
      )
      const before = requests.length
      await assert.rejects(
        cli([
          "create",
          "Orders",
          clientPublic,
          "42",
          ...op,
          "--output",
          grantFile,
        ]),
        error => error.stderr.includes("EEXIST"),
      )
      assert.equal(
        requests.length,
        before,
        "output collision must be rejected before issuing a grant",
      )

      const activated = await cli([
        "activate",
        grantFile,
        clientPrivate,
        "--url",
        origin,
        "--output",
        managementFile,
      ])
      assert.ok(!activated.stdout.includes(management.api_key))
      assert.equal(
        (await read_json(managementFile)).key.api_key,
        management.api_key,
      )
      await cli([
        "key",
        "delivery",
        "--url",
        origin,
        "--management-key-file",
        managementFile,
        "--expires-in-days",
        "30",
        "--output",
        deliveryFile,
      ])
      assert.equal(
        (await read_json(deliveryFile)).data.api_key,
        delivery.api_key,
      )
      await cli([
        "rotate-key",
        management.key_id,
        "--url",
        origin,
        "--management-key-file",
        managementFile,
        "--expires-in-days",
        "45",
        "--output",
        rotatedFile,
      ])
      assert.equal(
        (await read_json(rotatedFile)).data.api_key,
        replacement.api_key,
      )
      await cli([
        "audit",
        "--url",
        origin,
        "--management-key-file",
        rotatedFile,
      ])
      await cli([
        "revoke-key",
        delivery.key_id,
        "--url",
        origin,
        "--management-key-file",
        rotatedFile,
      ])
      await cli(["audit", ...op, "--limit", "100", "--offset", "0"])
      for (const path of [grantFile, managementFile, deliveryFile, rotatedFile])
        assert.equal((await stat(path)).mode & 0o777, 0o600)
      const failedOutput = join(directory, "failed-output.json")
      await assert.rejects(
        cli([
          "list",
          "--url",
          "http://notify.example.com",
          "--operator-key",
          operatorPrivate,
          "--output",
          failedOutput,
        ]),
        error => error.stderr.includes("HTTPS is required"),
      )
      await assert.rejects(stat(failedOutput), error => error.code === "ENOENT")
    } finally {
      if (server) await new Promise(resolve => server.close(resolve))
      await rm(directory, { recursive: true, force: true })
    }
  },
)
