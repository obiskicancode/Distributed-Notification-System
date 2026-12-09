import { readdir, readFile } from "node:fs/promises"
import { dirname, relative, resolve, sep } from "node:path"
import ts from "typescript"

const root = resolve(import.meta.dirname, "..")
const issues = []
async function scan(directory) {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    if (["node_modules", "dist", "dist-cjs", "coverage"].includes(item.name))
      continue
    const file = resolve(directory, item.name)
    if (item.isDirectory()) {
      await scan(file)
      continue
    }
    if (!/\.(?:ts|mjs|js)$/.test(item.name)) continue
    const path = relative(root, file).split(sep).join("/")
    const workspace = path.split("/").slice(0, 2).join("/")
    const source = ts.createSourceFile(
      file,
      await readFile(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    )
    const application_source =
      (path.includes("/src/") && !path.endsWith(".spec.ts")) ||
      path === "scripts/application.mjs"
    const runtime_config = path.startsWith("packages/runtime/src/config/")
    function inspect(node) {
      if (
        application_source &&
        !runtime_config &&
        ((ts.isPropertyAccessExpression(node) &&
          node.expression.getText(source) === "process" &&
          node.name.text === "env") ||
          (ts.isElementAccessExpression(node) &&
            node.expression.getText(source) === "process" &&
            node.argumentExpression &&
            ts.isStringLiteral(node.argumentExpression) &&
            node.argumentExpression.text === "env"))
      )
        issues.push(
          `${path}: read environment variables through @dns/runtime/config`,
        )

      let specifier
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
        specifier = node.moduleSpecifier
      if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          node.expression.getText(source) === "require")
      )
        specifier = node.arguments[0]
      if (specifier && ts.isStringLiteral(specifier)) {
        const name = specifier.text
        if (application_source && !runtime_config && name === "dotenv")
          issues.push(
            `${path}: load environment variables only in runtime config`,
          )
        const target = name.startsWith(".")
          ? relative(root, resolve(dirname(file), name))
              .split(sep)
              .join("/")
          : name
        const targetWorkspace = target.split("/").slice(0, 2).join("/")
        if (
          (target.startsWith("services/") || target.startsWith("packages/")) &&
          targetWorkspace !== workspace
        )
          issues.push(
            `${path}: import ${name} crosses a workspace boundary; use a public package export or an API`,
          )
        if (name.includes("node_modules") || name.startsWith("@dns/shared"))
          issues.push(`${path}: invalid workspace import ${name}`)
        if (
          workspace === "packages/runtime" &&
          (target.startsWith("services/") ||
            /^(pg|typeorm|@nestjs\/)/.test(name))
        )
          issues.push(
            `${path}: runtime must not own service persistence or framework wiring`,
          )
        if (
          workspace === "packages/contracts" &&
          ts.isImportDeclaration(node) &&
          !node.importClause?.isTypeOnly
        )
          issues.push(`${path}: contracts must import types only`)
      }
      if (
        workspace === "packages/contracts" &&
        source.statements.includes(node) &&
        !ts.isImportDeclaration(node) &&
        !ts.isExportDeclaration(node) &&
        !ts.isInterfaceDeclaration(node) &&
        !ts.isTypeAliasDeclaration(node)
      )
        issues.push(
          `${path}: contracts must contain only type declarations and exports`,
        )
      ts.forEachChild(node, inspect)
    }
    inspect(source)
  }
}
await scan(resolve(root, "services"))
await scan(resolve(root, "packages"))
await scan(resolve(root, "scripts"))
if (issues.length) {
  console.error(issues.join("\n"))
  process.exitCode = 1
} else console.log("Workspace import boundaries passed")
