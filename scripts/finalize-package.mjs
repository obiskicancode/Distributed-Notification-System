import { writeFile, mkdir } from "node:fs/promises"
await mkdir("dist-cjs", { recursive: true })
await writeFile(
  "dist-cjs/package.json",
  JSON.stringify({ type: "commonjs" }) + "\n",
)
