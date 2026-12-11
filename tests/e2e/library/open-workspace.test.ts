import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { openWorkspace } from "../../../src/index.js"
import { createTempWorkspace, type TempWorkspace, taskInput } from "../../helpers/temp-workspace.js"

let ws: TempWorkspace

beforeEach(async () => {
  ws = await createTempWorkspace()
  await mkdir(join(ws.root, ".logbook", "storage"), { recursive: true })
})

afterEach(async () => {
  await ws.cleanup()
})

describe("openWorkspace", () => {
  test("writes the same files the CLI reads, and reads what the CLI writes", async () => {
    const logbook = openWorkspace(ws.root)
    const epic = await logbook.epics.create({ title: "E", description: "d", outcome: "o" })
    if (!epic.ok) throw new Error(epic.error.message)
    const story = await logbook.stories.create({
      epicId: epic.data.epic.id,
      title: "S",
      description: "d",
      userValue: "v",
    })
    expect(story.ok).toBe(true)

    const cycle = await logbook.cycles.create({ name: "C", start: "2026-12-01", end: "2026-12-14" })
    if (!cycle.ok) throw new Error(cycle.error.message)
    const task = await logbook.tasks.create({
      ...taskInput({ category: "feature" }),
      cycleId: cycle.data.cycle.id,
    } as Parameters<typeof logbook.tasks.create>[0])
    if (!task.ok) throw new Error(task.error.message)

    const viaCli = await ws.cli("task:get", { id: task.data.task.id })
    expect(viaCli.data.task).toEqual(task.data.task)

    const fromCli = await ws.cli("task:create", taskInput({ title: "From CLI" }))
    const listed = await logbook.tasks.list({ status: "*" })
    expect(listed.ok && listed.data.items.map((item) => item.id).sort()).toEqual(
      [task.data.task.id, fromCli.data.task.id].sort()
    )
  })

  test("runs status updates, comments and cycle status in-process", async () => {
    const logbook = openWorkspace(ws.root)
    const created = await logbook.tasks.create(
      taskInput() as Parameters<typeof logbook.tasks.create>[0]
    )
    if (!created.ok) throw new Error(created.error.message)
    const id = created.data.task.id

    const moved = await logbook.tasks.updateStatus({ id, newStatus: "todo" })
    expect(moved.ok && moved.data.task.status).toBe("todo")
    const commented = await logbook.tasks.comment({ id, content: "looked at it" })
    expect(commented.ok && commented.data.task.status).toBe("todo")
    expect(commented.ok && commented.data.task.comments.map((c) => c.content)).toEqual([
      "looked at it",
    ])

    const refused = await logbook.tasks.updateStatus({ id, newStatus: "done" })
    expect(refused.ok).toBe(false)

    const noCycle = await logbook.cycles.status({})
    expect(!noCycle.ok && noCycle.error.code).toBe("no_active_cycle")
    expect((await logbook.tasks.get({ id: "task_missing" })).ok).toBe(false)
  })

  test("replays a retried mutation by operationId through the operation journal", async () => {
    const logbook = openWorkspace(ws.root)
    const input = { ...taskInput(), operationId: "op-1" } as Parameters<
      typeof logbook.tasks.create
    >[0]
    const first = await logbook.tasks.create(input)
    const again = await logbook.tasks.create(input)
    if (!first.ok || !again.ok) throw new Error(JSON.stringify([first, again]))
    expect(again.data.task.id).toBe(first.data.task.id)
    const listed = await logbook.tasks.list({})
    expect(listed.ok && listed.data.items).toHaveLength(1)
  })
})
