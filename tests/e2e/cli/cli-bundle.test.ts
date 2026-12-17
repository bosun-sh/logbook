import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { cp, mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises"
import { join } from "node:path"
import { LOGBOOK_VERSION } from "@logbook/shared/version.js"

// The published bin runs the single-file CLI bundle under node; build it the way `build:cli` does.
const repo = join(import.meta.dir, "../../..")
let dir: string
let bin: string
let root: string

const node = async (args: string[], stdin = "") => {
  const child = Bun.spawn(["node", bin, ...args], {
    cwd: root,
    env: { ...process.env, LOGBOOK_WORKSPACE_ROOT: root },
    stdin: new TextEncoder().encode(stdin),
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, exit] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { stdout, stderr, exit }
}

const call = async (tool: string, input: Record<string, unknown>) => {
  const { stdout, stderr, exit } = await node([tool], JSON.stringify(input))
  expect({ exit, stdout, stderr }).toMatchObject({ exit: 0 })
  const result = JSON.parse(stdout)
  expect(result.ok).toBe(true)
  return result.data
}

describe("CLI bundle", () => {
  beforeAll(async () => {
    // Inside the repo so the external @duckdb/node-api resolves from node_modules.
    await mkdir(join(repo, "node_modules/.cache"), { recursive: true })
    dir = await mkdtemp(join(repo, "node_modules/.cache/logbook-cli-bundle-"))
    // Same layout as the published package: bin/logbook.cjs runs dist/workspace/cli.bundle.js.
    const dist = join(dir, "dist/workspace")
    bin = join(dir, "bin/logbook.cjs")
    await mkdir(dist, { recursive: true })
    await cp(join(repo, "bin"), join(dir, "bin"), { recursive: true })
    root = join(dir, "workspace")
    await mkdir(root)
    const pkg = JSON.parse(await readFile(join(repo, "package.json"), "utf8"))
    const args = (pkg.scripts["build:cli"] as string).split(" ")
    args[args.indexOf("--outfile") + 1] = join(dist, "cli.bundle.js")
    const build = Bun.spawn(args, { cwd: repo, stdout: "pipe", stderr: "pipe" })
    expect(await build.exited).toBe(0)
    // init.ts reads hook-templates next to the running file, as in dist/workspace.
    await cp(join(repo, "src/workspace/hook-templates"), join(dist, "hook-templates"), {
      recursive: true,
    })
  }, 60_000)

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  test("prints the version without loading the store", async () => {
    const { stdout, exit } = await node(["--version"])
    expect(exit).toBe(0)
    expect(stdout.trim()).toBe(LOGBOOK_VERSION)
  })

  test("init writes the workspace from the bundle", async () => {
    const target = join(dir, "init-target")
    await mkdir(target)
    const { stdout, exit } = await node([
      "init",
      "--yes",
      "--path",
      target,
      "--mcp-client",
      "none",
      "--no-linear",
    ])
    expect(exit).toBe(0)
    expect(stdout).toContain("Workspace ready")
    expect((await stat(join(target, ".logbook"))).isDirectory()).toBe(true)
  }, 30_000)

  test("mcp answers initialize from the bundle", async () => {
    const request = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" })
    const { stdout, exit } = await node(["mcp"], `${request}\n`)
    expect(exit).toBe(0)
    expect(JSON.parse(stdout.trim().split("\n")[0] ?? "{}").result.serverInfo.version).toBe(
      LOGBOOK_VERSION
    )
  }, 30_000)

  test("a command that needs duckdb works from a cold start", async () => {
    await call("workspace:init", { path: root, migrateV1: false })
    const input = {
      title: "Task",
      description: "Bundle",
      definitionOfDone: "Verified",
      project: "example",
      milestone: "release",
      operationId: "bundle-op",
    }
    const { task } = await call("task:create", input)
    const operation = await call("operation:get", { operationId: "bundle-op" })
    expect(operation.state).toBe("committed")
    expect(operation.result.data.task).toEqual(task)
    expect(
      (await call("task:list", { status: "*" })).items.map((t: { id: string }) => t.id)
    ).toContain(task.id)
  }, 30_000)
})
