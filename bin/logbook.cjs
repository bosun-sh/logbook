#!/usr/bin/env node
const { spawnSync } = require("node:child_process")
const { existsSync } = require("node:fs")
const path = require("node:path")

// One tree-shaken file starts faster than the module tree; fall back to the tree if it is missing.
const dir = path.join(__dirname, "..", "dist", "workspace")
const bundle = path.join(dir, "cli.bundle.js")
const entry = existsSync(bundle) ? bundle : path.join(dir, "bin-cli.js")
if (!existsSync(entry)) {
  console.error(
    `logbook entrypoint not found at ${entry}. Reinstall the package or run the build step before publishing.`
  )
  process.exit(1)
}

const result = spawnSync(process.execPath, [entry, ...process.argv.slice(2)], { stdio: "inherit" })
if (result.error) {
  throw result.error
}
process.exit(result.status ?? 0)
