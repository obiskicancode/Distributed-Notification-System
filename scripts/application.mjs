/**
 * Operator CLI for provisioning applications, issuing and revoking keys, and
 * storing provider configurations directly against the notification store.
 *
 * @example
 * node scripts/application.mjs create "Orders" 100
 * node scripts/application.mjs configure <application-id> email ./smtp.json
 */
import dotenv from "dotenv"
import { readFile } from "node:fs/promises"
import { NotificationStore } from "../shared/dist/application/store.js"
import { validate_configuration } from "../shared/dist/application/configuration.js"
dotenv.config({ quiet: true })
const [command, id, argument] = process.argv.slice(2)
const store = new NotificationStore()
try {
  await store.initialize()
  let result
  switch (command) {
    case "create":
      result = await store.create_application(
        id ?? "",
        argument === undefined ? 100 : Number(argument),
      )
      break
    case "list":
      result = await store.list_applications()
      break
    case "key":
      result = await store.issue_key(id, argument ?? "delivery")
      break
    case "revoke-key":
      await store.revoke_key(id)
      result = { revoked_key_id: id }
      break
    case "disable":
      await store.set_enabled(id, false)
      result = { disabled_application_id: id }
      break
    case "enable":
      await store.set_enabled(id, true)
      result = { enabled_application_id: id }
      break
    case "configure": {
      const [file] = process.argv.slice(5)
      if (!["email", "push", "webhook"].includes(argument) || !file)
        throw new Error(
          "Usage: configure <application-id> <email|push|webhook> <json-file|->",
        )
      let raw = ""
      if (file === "-") {
        for await (const chunk of process.stdin) raw += chunk.toString()
      } else raw = await readFile(file, "utf8")
      const configuration = await validate_configuration(
        argument,
        JSON.parse(raw),
      )
      result = await store.configure(id, argument, configuration)
      if (argument === "webhook")
        result = { ...result, webhook_secret: configuration.secret }
      break
    }
    default:
      throw new Error(
        "Commands: create <name> [requests-per-minute], list, key <application-id> [delivery|management], revoke-key <key-id>, enable|disable <application-id>, configure <application-id> <email|push|webhook> <json-file|->",
      )
  }
  process.stdout.write(JSON.stringify(result, null, 2) + "\n")
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  await store.close()
}
