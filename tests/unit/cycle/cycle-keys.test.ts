import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { assignCycleTask } from "@logbook/cycle/assign-task.js"
import { closeCycle } from "@logbook/cycle/close.js"
import { createCycle } from "@logbook/cycle/create.js"
import { deleteCycle } from "@logbook/cycle/delete.js"
import { addCycleGoal } from "@logbook/cycle/edit-goals.js"
import { getCycle } from "@logbook/cycle/get.js"
import { reportCycleStatus } from "@logbook/cycle/report-status.js"
import { startCycle } from "@logbook/cycle/start.js"
import { updateCycle } from "@logbook/cycle/update.js"
import { createTask } from "@logbook/task/create.js"
import { listTasks } from "@logbook/task/list.js"
import { makeLogbookLayer } from "@logbook/workspace/layers.js"
import { resolveWorkspacePaths } from "@logbook/workspace/storage-layout.js"
import { Effect } from "effect"

let root: string
const run = (effect: Effect.Effect<any, never, any>): Promise<any> =>
  Effect.runPromise(Effect.provide(effect, makeLogbookLayer(root)) as Effect.Effect<unknown>)

const plan = (name: string) =>
  run(createCycle({ name, start: "2026-12-01", end: "2026-12-14" })).then((r) => r.data.cycle)

const task = (cycleId?: string, project = "bosun") =>
  run(
    createTask({
      title: "Task",
      description: "Body",
      definitionOfDone: "Done",
      project,
      milestone: "m",
      ...(cycleId === undefined ? {} : { cycleId }),
    })
  )

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "logbook-cycle-keys-"))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
  Reflect.deleteProperty(process.env, "LOGBOOK_TASK_KEYS")
})

describe("flag off", () => {
  test("cycles get no key and ids stay uuids", async () => {
    const cycle = await plan("bosun/Sprint 1")
    expect(cycle.key).toBeUndefined()
    expect(cycle.id).toMatch(/^cycle_/)
  })
})

describe("flag on", () => {
  beforeEach(() => {
    process.env.LOGBOOK_TASK_KEYS = "1"
  })

  test("mints <group>-c<n> per group from the name prefix; the uuid stays the id", async () => {
    const a = await plan("bosun/One")
    const b = await plan("bosun/Two")
    const c = await plan("mate/One")
    expect([a.key, b.key, c.key]).toEqual(["bosun-c1", "bosun-c2", "mate-c1"])
    expect(a.id).toMatch(/^cycle_/)
  })

  test("a cycle without a group prefix gets no key", async () => {
    expect((await plan("Sprint")).key).toBeUndefined()
  })

  test("cycle keys never collide with task keys <group>-<n>", async () => {
    const t = await task()
    const c = await plan("bosun/One")
    expect(t.data.task.id).toBe("bosun-1")
    expect(c.key).toBe("bosun-c1")
    expect(c.key).not.toBe(t.data.task.id)
  })

  test("key and uuid both resolve in every cycle tool", async () => {
    const cycle = await plan("bosun/One")
    expect((await run(getCycle({ id: "bosun-c1" }))).data.cycle.id).toBe(cycle.id)
    expect((await run(getCycle({ id: cycle.id }))).data.cycle.key).toBe("bosun-c1")
    expect((await run(updateCycle({ id: "bosun-c1", name: "bosun/Renamed" }))).data.cycle.id).toBe(
      cycle.id
    )
    expect(
      (
        await run(
          addCycleGoal({ cycleId: "bosun-c1", title: "G", outcome: "o", epicIds: [], taskIds: [] })
        )
      ).ok
    ).toBe(true)
    expect((await run(startCycle({ id: "bosun-c1" }))).data.cycle.status).toBe("active")
    expect((await run(reportCycleStatus({ id: "bosun-c1" }))).data.cycle.id).toBe(cycle.id)
    expect((await run(closeCycle({ id: "bosun-c1" }))).data.cycle.status).toBe("closed")
  })

  test("tasks store the uuid when given a key; list filters by key; delete by key", async () => {
    const cycle = await plan("bosun/One")
    const created = await task("bosun-c1")
    expect(created.data.task.cycleId).toBe(cycle.id)
    const other = await task()
    const assigned = await run(assignCycleTask({ taskId: other.data.task.id, cycleId: "bosun-c1" }))
    expect(assigned.data.task.cycleId).toBe(cycle.id)
    const listed = await run(listTasks({ cycleId: "bosun-c1" }))
    expect(listed.data.items).toHaveLength(2)
    const removed = await run(deleteCycle({ id: "bosun-c1", force: true }))
    expect(removed.data.detachedTaskIds).toHaveLength(2)
  })

  test("an unknown key is not_found", async () => {
    const result = await run(getCycle({ id: "bosun-c9" }))
    expect(result.ok).toBe(false)
  })

  test("backfill numbers old cycles by creation date, uuid tie-break, once", async () => {
    delete process.env.LOGBOOK_TASK_KEYS
    const first = await plan("bosun/Old A")
    const second = await plan("bosun/Old B")
    const other = await plan("mate/Old")
    const free = await plan("Loose")
    process.env.LOGBOOK_TASK_KEYS = "1"

    const keys = () => readFile(resolveWorkspacePaths(root).cycles, "utf8")
    await run(getCycle({ id: first.id })) // opening the workspace runs the backfill
    const after = (id: string) => run(getCycle({ id })).then((r) => r.data.cycle)
    const [a, b, m, f] = await Promise.all([first, second, other, free].map((c) => after(c.id)))
    expect([a.key, b.key, m.key, f.key]).toEqual(["bosun-c1", "bosun-c2", "mate-c1", undefined])
    expect([a.id, b.id]).toEqual([first.id, second.id])

    const before = await keys()
    await run(getCycle({ id: first.id }))
    await run(getCycle({ id: first.id }))
    expect(await keys()).toBe(before)
    expect((await after(first.id)).key).toBe("bosun-c1")
    const fresh = await plan("bosun/New")
    expect(fresh.key).toBe("bosun-c3")
  })
})
