// No effect imports: --help and --version must start without loading the runtime.
import { LOGBOOK_VERSION } from "@logbook/shared/version.js"

export const LOGBOOK_CLI_HELP = `logbook ${LOGBOOK_VERSION}

Usage:
  logbook init
  logbook <command> [--flag value]
  logbook mcp
  logbook --help
  logbook --version

Common commands:
  logbook init
  logbook workspace:init
  logbook workspace:status
  logbook board --root ~/repos --out /tmp/board.html --open
  logbook task:create --title "..." --description "..." --definition-of-done "..."
  logbook task:list --status "*"
  logbook task:current
  logbook cycle:create --name "Sprint 1" --start 2026-12-01 --end 2026-12-14
  logbook cycle:status
  logbook sync:linear:setup --team-url https://linear.app/<workspace>/team/<team>
  logbook sync:linear:status

MCP:
  Configure MCP clients to run: logbook mcp

All tool commands write one JSON envelope to stdout.
`
