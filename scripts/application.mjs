// CLI for the real HTTP API. Workstation credentials are explicit file arguments.
import { readFile, open, unlink } from "node:fs/promises"
import { generateKeyPairSync, randomUUID } from "node:crypto"
import { parseArgs } from "node:util"
import {
  activation_context,
  activation_message,
  decrypt_key,
  operator_message,
  sign_proof,
} from "@dns/runtime/http/credential-proof"

const usage = `Usage: pnpm app COMMAND [ARGUMENTS] [OPTIONS]

Local key generation (no server connection):
  operator-keygen PRIVATE_PEM PUBLIC_PEM
  client-keygen PRIVATE_BUNDLE_JSON PUBLIC_BUNDLE_JSON

Operator commands (require --url ORIGIN --operator-key PRIVATE_PEM):
  create NAME PUBLIC_BUNDLE_JSON [RATE_LIMIT]
  reissue-activation APPLICATION_ID PUBLIC_BUNDLE_JSON
  revoke-activation APPLICATION_ID ACTIVATION_ID
  revoke-all-keys APPLICATION_ID
  list
  enable APPLICATION_ID
  disable APPLICATION_ID
  audit [APPLICATION_ID]

Application activation (requires --url ORIGIN):
  activate GRANT_JSON PRIVATE_BUNDLE_JSON

Management commands (require --url ORIGIN --management-key-file FILE):
  key [delivery|management]
  rotate-key KEY_ID
  revoke-key KEY_ID
  audit
  configure APPLICATION_ID email|push|webhook JSON_FILE_OR_DASH

Options:
  --url ORIGIN                  Explicit API origin, e.g. https://notify.example.com
  --operator-key FILE           Operator Ed25519 private PEM; never sent to the server
  --management-key-file FILE    Raw API key or JSON output from activate/key/rotate-key
  --output FILE                 Save JSON with mode 0600; never overwrite an existing file
  --expires-in-days DAYS        Lifetime for key/rotate-key (1-90; server default 30)
  --expires-in-seconds SECONDS  Lifetime for create/reissue-activation (60-1800; default 900)
  --limit COUNT --offset COUNT  Pagination for list/audit
  --help                        Print this help

No CLI credentials or API address are read from .env or application runtime config.`

const specifications = {
  "operator-keygen": [2, 2, []],
  "client-keygen": [2, 2, []],
  create: [2, 3, ["url", "operator-key", "expires-in-seconds"]],
  "reissue-activation": [2, 2, ["url", "operator-key", "expires-in-seconds"]],
  "revoke-activation": [2, 2, ["url", "operator-key"]],
  "revoke-all-keys": [1, 1, ["url", "operator-key"]],
  list: [0, 0, ["url", "operator-key", "limit", "offset"]],
  enable: [1, 1, ["url", "operator-key"]],
  disable: [1, 1, ["url", "operator-key"]],
  activate: [2, 2, ["url"]],
  key: [0, 1, ["url", "management-key-file", "expires-in-days"]],
  "rotate-key": [1, 1, ["url", "management-key-file", "expires-in-days"]],
  "revoke-key": [1, 1, ["url", "management-key-file"]],
  audit: [
    0,
    1,
    ["url", "operator-key", "management-key-file", "limit", "offset"],
  ],
  configure: [3, 3, ["url", "management-key-file"]],
}

async function json_file(path) {
  const raw = await readFile(path, "utf8")
  try {
    return JSON.parse(raw)
  } catch {
    throw new Error(`Invalid JSON in input file: ${path}`)
  }
}
async function public_bundle(path) {
  const value = await json_file(path)
  // A client's bundle cannot select its own application name or quota.
  return {
    signing_public_key: value.signing_public_key,
    encryption_public_key: value.encryption_public_key,
  }
}
async function management_key(path) {
  if (!path) throw new Error("This command requires --management-key-file FILE")
  const raw = (await readFile(path, "utf8")).trim()
  let value
  try {
    const parsed = JSON.parse(raw)
    value =
      parsed?.key?.api_key ??
      parsed?.data?.api_key ??
      parsed?.api_key ??
      (typeof parsed === "string" ? parsed : undefined)
  } catch {
    value = raw
  }
  if (
    typeof value !== "string" ||
    !/^dns_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[A-Za-z0-9_-]{43}$/.test(
      value,
    )
  )
    throw new Error(
      "Management key file must contain a raw API key or key JSON returned by the CLI",
    )
  return value
}
function integer(value, name, min, max) {
  if (
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(Number(value)) ||
    Number(value) < min ||
    Number(value) > max
  )
    throw new Error(`${name} must be an integer between ${min} and ${max}`)
  return Number(value)
}
const pair = type =>
  generateKeyPairSync(type, {
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  })
async function write_pair(privatePath, publicPath, privateValue, publicValue) {
  const privateFile = await open(privatePath, "wx", 0o600)
  let publicFile
  try {
    publicFile = await open(publicPath, "wx", 0o644)
  } catch (error) {
    await privateFile.close()
    await unlink(privatePath)
    throw error
  }
  try {
    await privateFile.writeFile(privateValue)
    await publicFile.writeFile(publicValue)
  } finally {
    await privateFile.close()
    await publicFile.close()
  }
}

let outputFile,
  outputPath,
  outputCompleted = false
try {
  const args = process.argv.slice(2)
  if (args[0] === "--") args.shift()
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    strict: true,
    options: {
      url: { type: "string" },
      "operator-key": { type: "string" },
      "management-key-file": { type: "string" },
      output: { type: "string" },
      "expires-in-days": { type: "string" },
      "expires-in-seconds": { type: "string" },
      limit: { type: "string" },
      offset: { type: "string" },
      help: { type: "boolean" },
    },
  })
  if (values.help || !positionals.length) {
    console.log(usage)
    process.exit(0)
  }
  const [command, id, argument, file] = positionals
  const spec = specifications[command]
  if (!spec)
    throw new Error(`Unknown command: ${command}. Use --help for usage.`)
  const [minimum, maximum, supported] = spec
  if (positionals.length - 1 < minimum || positionals.length - 1 > maximum)
    throw new Error(`Invalid arguments for ${command}. Use --help for usage.`)
  for (const name of Object.keys(values))
    if (name !== "output" && !supported.includes(name))
      throw new Error(`--${name} is not supported by ${command}`)
  const uuidArgument =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
  if (
    [
      "reissue-activation",
      "revoke-activation",
      "revoke-all-keys",
      "enable",
      "disable",
      "configure",
      "rotate-key",
      "revoke-key",
    ].includes(command) ||
    (command === "audit" && id)
  ) {
    if (!uuidArgument.test(id))
      throw new Error(
        "Use the application/key UUID as the ID argument, never the full API key or activation token",
      )
  }
  if (command === "revoke-activation" && !uuidArgument.test(argument))
    throw new Error("ACTIVATION_ID must be a UUID, not the activation token")
  if (values["operator-key"] && values["management-key-file"])
    throw new Error(
      "Choose --operator-key or --management-key-file for a command, not both",
    )
  const days =
    values["expires-in-days"] === undefined
      ? {}
      : {
          expires_in_days: integer(
            values["expires-in-days"],
            "--expires-in-days",
            1,
            90,
          ),
        }
  const lifetime =
    values["expires-in-seconds"] === undefined
      ? {}
      : {
          expires_in_seconds: integer(
            values["expires-in-seconds"],
            "--expires-in-seconds",
            60,
            1800,
          ),
        }
  const query = new URLSearchParams()
  if (values.limit !== undefined)
    query.set("limit", String(integer(values.limit, "--limit", 1, 100)))
  if (values.offset !== undefined)
    query.set(
      "offset",
      String(integer(values.offset, "--offset", 0, Number.MAX_SAFE_INTEGER)),
    )
  const page = query.size ? `?${query}` : ""

  async function request(method, path, body, auth = "operator") {
    if (!values.url)
      throw new Error(
        "Network commands require --url ORIGIN; there is no default server",
      )
    const origin = new URL(values.url)
    if (
      !["http:", "https:"].includes(origin.protocol) ||
      origin.username ||
      origin.password ||
      origin.search ||
      origin.hash ||
      origin.pathname !== "/"
    )
      throw new Error(
        "--url must be an HTTP(S) origin without credentials, a path, a query or a fragment",
      )
    if (
      origin.protocol === "http:" &&
      !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)
    )
      throw new Error("HTTPS is required except for local loopback development")
    const url = new URL(`/api/v1${path}`, origin)
    const headers =
      body === undefined ? {} : { "Content-Type": "application/json" }
    if (auth === "management")
      headers["X-API-Key"] = await management_key(values["management-key-file"])
    else if (auth === "operator") {
      if (!values["operator-key"])
        throw new Error("This command requires --operator-key PRIVATE_PEM")
      const timestamp = String(Math.floor(Date.now() / 1000)),
        nonce = randomUUID()
      headers["X-Operator-Timestamp"] = timestamp
      headers["X-Operator-Nonce"] = nonce
      headers["X-Operator-Signature"] = sign_proof(
        operator_message(
          method,
          url.pathname + url.search,
          timestamp,
          nonce,
          body,
        ),
        await readFile(values["operator-key"], "utf8"),
      )
    }
    const response = await fetch(url, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(15000),
    })
    const text = await response.text()
    let result
    try {
      result = text ? JSON.parse(text) : undefined
    } catch {
      throw new Error(`HTTP ${response.status}: the server did not return JSON`)
    }
    if (!response.ok)
      throw new Error(
        `HTTP ${response.status}: ${JSON.stringify(result?.message ?? "Request failed")}`,
      )
    return result
  }

  // Reserve the destination before any activation or issuance can consume a credential.
  if (values.output) {
    outputPath = values.output
    outputFile = await open(outputPath, "wx", 0o600)
  }
  let result
  switch (command) {
    case "operator-keygen": {
      const keys = pair("ed25519")
      await write_pair(id, argument, keys.privateKey, keys.publicKey)
      result = { private_key_file: id, public_key_file: argument }
      break
    }
    case "client-keygen": {
      const signing = pair("ed25519"),
        encryption = pair("x25519")
      await write_pair(
        id,
        argument,
        JSON.stringify(
          {
            signing_private_key: signing.privateKey,
            encryption_private_key: encryption.privateKey,
          },
          null,
          2,
        ) + "\n",
        JSON.stringify(
          {
            signing_public_key: signing.publicKey,
            encryption_public_key: encryption.publicKey,
          },
          null,
          2,
        ) + "\n",
      )
      result = { private_bundle: id, public_bundle: argument }
      break
    }
    case "create":
      result = await request("POST", "/applications", {
        name: id,
        rate_limit:
          file === undefined ? 100 : integer(file, "RATE_LIMIT", 1, 100000),
        ...(await public_bundle(argument)),
        ...lifetime,
      })
      break
    case "activate": {
      const raw = await json_file(id),
        keys = await json_file(argument)
      const grant = raw.data?.activation ?? raw.data ?? raw.activation ?? raw
      const uuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
      if (
        !uuid.test(grant.application_id) ||
        !uuid.test(grant.activation_id) ||
        typeof grant.activation_token !== "string" ||
        typeof grant.challenge !== "string"
      )
        throw new Error(
          "Activation file must contain the grant returned by registration or reissue",
        )
      const signature = sign_proof(
        activation_message(
          grant.application_id,
          grant.activation_id,
          grant.activation_token,
          grant.challenge,
        ),
        keys.signing_private_key,
      )
      const response = await request(
        "POST",
        `/applications/${grant.application_id}/activate`,
        { activation_token: grant.activation_token, signature },
        "activation",
      )
      if (
        response?.data?.application_id !== grant.application_id ||
        response?.data?.activation_id !== grant.activation_id
      )
        throw new Error(
          "Activation response does not match the requested grant",
        )
      result = {
        application_id: response.data.application_id,
        key: decrypt_key(
          response.data.encrypted_key,
          keys.encryption_private_key,
          activation_context(grant.application_id, grant.activation_id),
        ),
      }
      break
    }
    case "reissue-activation":
      result = await request("POST", `/applications/${id}/activations`, {
        ...(await public_bundle(argument)),
        ...lifetime,
      })
      break
    case "revoke-activation":
      result = await request(
        "DELETE",
        `/applications/${id}/activations/${argument}`,
      )
      break
    case "revoke-all-keys":
      result = await request("DELETE", `/applications/${id}/keys`)
      break
    case "list":
      result = await request("GET", `/applications${page}`)
      break
    case "key":
      result = await request(
        "POST",
        "/applications/me/keys",
        { role: id ?? "delivery", ...days },
        "management",
      )
      break
    case "rotate-key":
      result = await request(
        "POST",
        `/applications/me/keys/${id}/rotate`,
        days,
        "management",
      )
      break
    case "revoke-key":
      result = await request(
        "DELETE",
        `/applications/me/keys/${id}`,
        undefined,
        "management",
      )
      break
    case "audit": {
      if (id && !values["operator-key"])
        throw new Error(
          "An application ID on audit requires --operator-key; management keys can inspect only their own application",
        )
      const operator = !!values["operator-key"]
      result = await request(
        "GET",
        (operator
          ? id
            ? `/applications/${id}/audit-events`
            : "/applications/audit-events"
          : "/applications/me/audit-events") + page,
        undefined,
        operator ? "operator" : "management",
      )
      break
    }
    case "enable":
    case "disable":
      result = await request("PATCH", `/applications/${id}`, {
        enabled: command === "enable",
      })
      break
    case "configure": {
      if (!["email", "push", "webhook"].includes(argument))
        throw new Error("Configuration kind must be email, push or webhook")
      const current = await request(
        "GET",
        "/applications/me",
        undefined,
        "management",
      )
      if (current.data.id !== id)
        throw new Error("Management key belongs to a different application")
      let body
      if (file === "-") {
        let input = ""
        for await (const chunk of process.stdin) input += chunk.toString()
        try {
          body = JSON.parse(input)
        } catch {
          throw new Error("Invalid configuration JSON on stdin")
        }
      } else body = await json_file(file)
      result = await request(
        "PUT",
        `/applications/me/configurations/${argument}`,
        body,
        "management",
      )
      break
    }
  }
  const output = JSON.stringify(result ?? { success: true }, null, 2) + "\n"
  if (outputFile) {
    await outputFile.writeFile(output)
    outputCompleted = true
    console.log(JSON.stringify({ output_file: outputPath }))
  } else console.log(output.trimEnd())
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  if (outputFile) {
    await outputFile.close()
    // Only discard an empty file created by this invocation, never existing user data.
    if (!outputCompleted && (await readFile(outputPath)).length === 0)
      await unlink(outputPath)
  }
}
