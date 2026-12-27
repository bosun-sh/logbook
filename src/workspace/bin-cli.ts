import { LOGBOOK_VERSION } from "@logbook/shared/version.js"
import { LOGBOOK_CLI_HELP } from "./cli-help.js"

// Everything heavy (effect, the layers, duckdb) is imported after the argument is known,
// so --help and --version never load it.
const argv = process.argv.slice(2)

if (argv[0] === "--help" || argv[0] === "-h" || argv[0] === "help") {
  process.stdout.write(LOGBOOK_CLI_HELP)
  process.exit(0)
} else if (argv[0] === "--version" || argv[0] === "-v" || argv[0] === "version") {
  process.stdout.write(`${LOGBOOK_VERSION}\n`)
  process.exit(0)
} else if (argv[0] === "mcp") {
  const { runMcpStdio } = await import("./mcp-stdio.js")
  runMcpStdio()
} else if (argv[0] === "init") {
  const { runInitOnboarding } = await import("./init-onboarding.js")
  process.exit(await runInitOnboarding(argv.slice(1)))
} else {
  const { runCli } = await import("./cli-adapter.js")
  const { makeLogbookLayer } = await import("./layers.js")
  type Layer = NonNullable<Parameters<typeof runCli>[1]>["layer"]
  const workspaceRoot = process.env.LOGBOOK_WORKSPACE_ROOT ?? process.cwd()
  const layer = makeLogbookLayer(workspaceRoot) as unknown as Layer

  const chunks: Buffer[] = []
  process.stdin.on("data", (chunk: Buffer) => chunks.push(chunk))
  process.stdin.on("end", async () => {
    const stdin = Buffer.concat(chunks).toString("utf8")
    process.exit(await runCli(argv, { stdin, layer }))
  })

  if (process.stdin.readableEnded) {
    process.exit(await runCli(argv, { stdin: "", layer }))
  }
}
