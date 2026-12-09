import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { workspace_env_path } from "./load-env"

it("locates the root env file from the workspace root and nested services", () => {
  const root = mkdtempSync(join(tmpdir(), "dns-config-"))
  try {
    writeFileSync(join(root, "pnpm-workspace.yaml"), "packages: []\n")
    const service = join(root, "services", "gateway-service")
    mkdirSync(service, { recursive: true })
    expect(workspace_env_path(root)).toBe(join(root, ".env"))
    expect(workspace_env_path(service)).toBe(join(root, ".env"))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
