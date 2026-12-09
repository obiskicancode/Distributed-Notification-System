import * as dotenv from "dotenv"
import { existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

/** Finds the workspace .env from the root or any service working directory. */
export function workspace_env_path(start = process.cwd()): string {
  let directory = resolve(start)
  while (!existsSync(join(directory, "pnpm-workspace.yaml"))) {
    const parent = dirname(directory)
    if (parent === directory) return join(resolve(start), ".env")
    directory = parent
  }
  return join(directory, ".env")
}

// Existing process variables (including container env_file values) take precedence.
dotenv.config({ quiet: true, path: workspace_env_path() })
