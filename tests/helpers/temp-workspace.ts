import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type RunCliOptions, runCli } from "@logbook/workspace/cli-adapter.js"
import { makeLogbookLayer } from "@logbook/workspace/layers.js"

export type Envelope = { ok: boolean; data?: any; error?: any; warnings?: any }

export type TempWorkspace = {
  readonly root: string
  readonly cli: (alias: string, input?: Record<string, unknown>) => Promise<Envelope>
  readonly cleanup: () => Promise<void>
}

/** A fresh workspace on disk, driven through the CLI adapter with the real file layer. */
export const createTempWorkspace = async (): Promise<TempWorkspace> => {
  const root = await mkdtemp(join(tmpdir(), "logbook-ws-"))
  const layer = makeLogbookLayer(root) as unknown as RunCliOptions["layer"]
  return {
    root,
    cli: async (alias, input = {}) => {
      let out = ""
      await runCli([alias], {
        stdin: JSON.stringify(input),
        stdout: (chunk) => {
          out += chunk
        },
        layer,
      })
      return JSON.parse(out) as Envelope
    },
    cleanup: () => rm(root, { recursive: true, force: true }),
  }
}

export const taskInput = (overrides: Record<string, unknown> = {}) => ({
  title: "Task",
  description: "Body",
  definitionOfDone: "Done",
  project: "mate",
  milestone: "m4",
  ...overrides,
})
