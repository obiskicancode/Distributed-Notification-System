// Optional HTTP client: all policy and persistence remain in the gateway.
import dotenv from "dotenv"
import { readFile } from "node:fs/promises"
dotenv.config({ quiet: true })
const args = process.argv.slice(2)
if (args[0] === "--") args.shift()
const [command, id, argument, file] = args
const base =
  (process.env.NOTIFICATION_API_URL ?? "http://localhost:3000").replace(
    /\/$/,
    "",
  ) + "/api/v1"
async function request(method, path, body, management = false) {
  const credential = management
    ? process.env.APPLICATION_MANAGEMENT_KEY
    : process.env.PROVISIONING_TOKEN
  if (!credential)
    throw new Error(
      management ? "Set APPLICATION_MANAGEMENT_KEY" : "Set PROVISIONING_TOKEN",
    )
  const response = await fetch(base + path, {
    method,
    headers: {
      [management ? "X-API-Key" : "X-Provisioning-Token"]: credential,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15000),
  })
  const text = await response.text(),
    result = text ? JSON.parse(text) : undefined
  if (!response.ok)
    throw new Error(
      `HTTP ${response.status}: ${JSON.stringify(result?.message ?? "Request failed")}`,
    )
  return result
}
try {
  let result
  switch (command) {
    case "create":
      result = await request("POST", "/applications", {
        name: id,
        rate_limit: argument === undefined ? 100 : Number(argument),
      })
      break
    case "list":
      result = await request("GET", "/applications")
      break
    case "key":
      result = await request("POST", `/applications/${id}/keys`, {
        role: argument ?? "delivery",
      })
      break
    case "revoke-key":
      result = await request(
        "DELETE",
        `/applications/me/keys/${id}`,
        undefined,
        true,
      )
      break
    case "enable":
    case "disable":
      result = await request("PATCH", `/applications/${id}`, {
        enabled: command === "enable",
      })
      break
    case "configure": {
      if (!["email", "push", "webhook"].includes(argument) || !file)
        throw new Error(
          "Usage: configure APPLICATION_ID email|push|webhook JSON_FILE_OR_DASH",
        )
      const current = await request("GET", "/applications/me", undefined, true)
      if (current.data.id !== id)
        throw new Error("Management key belongs to a different application")
      let input = ""
      if (file === "-") {
        for await (const chunk of process.stdin) input += chunk.toString()
      } else input = await readFile(file, "utf8")
      result = await request(
        "PUT",
        `/applications/me/configurations/${argument}`,
        JSON.parse(input),
        true,
      )
      break
    }
    default:
      throw new Error(
        "Commands: create NAME [RATE], list, key APPLICATION_ID [delivery|management], revoke-key KEY_ID, enable|disable APPLICATION_ID, configure APPLICATION_ID KIND JSON_FILE_OR_DASH",
      )
  }
  console.log(JSON.stringify(result ?? { success: true }, null, 2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
