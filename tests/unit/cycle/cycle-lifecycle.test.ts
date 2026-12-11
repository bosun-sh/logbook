import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { assignCycleTask } from "@logbook/cycle/assign-task.js"
import { closeCycle } from "@logbook/cycle/close.js"
import { createCycle } from "@logbook/cycle/create.js"
import { deleteCycle } from "@logbook/cycle/delete.js"
import { addCycleGoal, removeCycleGoal, updateCycleGoal } from "@logbook/cycle/edit-goals.js"
import { getCycle } from "@logbook/cycle/get.js"
import { listCycles } from "@logbook/cycle/list.js"
import { startCycle } from "@logbook/cycle/start.js"
import { updateCycle } from "@logbook/cycle/update.js"
import { createTask } from "@logbook/task/create.js"
import { getTask } from "@logbook/task/get.js"
import { updateTaskStatus } from "@logbook/task/update.js"
import { makeLogbookLayer } from "@logbook/workspace/layers.js"
import { Effect } from "effect"

let root: string
const run = (effect: Effect.Effect<any, never, any>): Promise<any> =>
  Effect.runPromise(Effect.provide(effect, makeLogbookLayer(root)) as Effect.Effect<unknown>)

const plan = (overrides: Record<string, unknown> = {}) =>
  run(createCycle({ name: "Sprint 1", start: "2026-12-01", end: "2026-12-14", ...overrides }))

const task = (overrides: Record<string, unknown> = {}) =>
  run(
    createTask({
      title: "Task",
      description: "Body",
      definitionOfDone: "Done",
      project: "mate",
      milestone: "m4",
      ...overrides,
    })
  )

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "logbook-cycle-"))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe("cycle records", () => {
  test("creates a planned cycle stored as one JSONL line", async () => {
    const created = await plan({
      capacity: { debt: 30, feature: 70 },
      onEarlyFinish: "pull-backlog:debt",
    })
    expect(created.ok).toBe(true)
    expect(created.data.cycle).toMatchObject({
      kind: "cycle",
      status: "planned",
      goals: [],
      capacity: { debt: 30, feature: 70 },
      onEarlyFinish: "pull-backlog:debt",
    })

    const lines = (await readFile(join(root, ".logbook/storage/cycles.jsonl"), "utf8"))
      .trim()
      .split("\n")
    expect(lines).toHaveLength(1)
    expect((await run(getCycle({ id: created.data.cycle.id }))).data.cycle).toEqual(
      created.data.cycle
    )
  })

  test("validates dates, capacity and the early-finish rule", async () => {
    const invalid = [
      { start: "2026-12-15", end: "2026-12-01" },
      { start: "2026-02-30" },
      { capacity: { debt: 60, feature: 50 } },
      { capacity: { Debt: 10 } },
      { capacity: { debt: 10.5 } },
      { onEarlyFinish: "pull-backlog:" },
      { onEarlyFinish: "sleep" },
      { name: " " },
    ]
    for (const overrides of invalid) {
      const result = await plan(overrides)
      expect(result.ok).toBe(false)
      expect(result.error.code).toBe("validation_error")
    }
    expect((await plan({ capacity: { debt: 30, feature: 70 } })).ok).toBe(true)
  })

  test("updates the plan and lists cycles in calendar order with a status filter", async () => {
    const later = (await plan({ name: "Later", start: "2027-01-01", end: "2027-01-14" })).data.cycle
    const first = (await plan()).data.cycle
    const updated = await run(updateCycle({ id: first.id, name: "Renamed", capacity: { bug: 20 } }))
    expect(updated.data.cycle).toMatchObject({ name: "Renamed", capacity: { bug: 20 } })

    const listed = await run(listCycles({}))
    expect(listed.data.items.map((cycle: { id: string }) => cycle.id)).toEqual([first.id, later.id])
    await run(startCycle({ id: later.id }))
    const active = await run(listCycles({ status: "active" }))
    expect(active.data.items.map((cycle: { id: string }) => cycle.id)).toEqual([later.id])
  })
})

describe("cycle lifecycle", () => {
  test("moves planned -> active -> closed only, with one active cycle per workspace", async () => {
    const one = (await plan()).data.cycle
    const two = (await plan({ name: "Sprint 2" })).data.cycle

    expect((await run(closeCycle({ id: one.id }))).error.code).toBe("transition_not_allowed")
    const started = await run(startCycle({ id: one.id }))
    expect(started.data.cycle.status).toBe("active")
    expect(started.data.cycle.startedAt).toBeString()

    const second = await run(startCycle({ id: two.id }))
    expect(second.error.code).toBe("active_cycle_exists")
    expect(second.error.details.activeCycleId).toBe(one.id)

    expect((await run(startCycle({ id: one.id }))).error.code).toBe("transition_not_allowed")
    const closed = await run(closeCycle({ id: one.id }))
    expect(closed.data.cycle.status).toBe("closed")
    expect((await run(startCycle({ id: one.id }))).error.code).toBe("transition_not_allowed")
    expect((await run(updateCycle({ id: one.id, name: "Late edit" }))).error.code).toBe(
      "cycle_closed"
    )
    expect((await run(startCycle({ id: two.id }))).ok).toBe(true)
  })

  test("closing reports tasks that are neither done nor canceled", async () => {
    const cycle = (await plan()).data.cycle
    const open = (await task({ title: "Open", cycleId: cycle.id, category: "debt" })).data.task
    const finished = (await task({ title: "Finished", cycleId: cycle.id })).data.task
    await task({ title: "Elsewhere" })
    await run(updateTaskStatus({ id: finished.id, newStatus: "todo" }))
    await run(updateTaskStatus({ id: finished.id, newStatus: "in_progress" }))
    await run(
      updateTaskStatus({
        id: finished.id,
        newStatus: "pending_review",
        comment: { content: "ready" },
      })
    )
    const done = await run(updateTaskStatus({ id: finished.id, newStatus: "done" }))
    expect(done.data.task.status).toBe("done")

    await run(startCycle({ id: cycle.id }))
    const closed = await run(closeCycle({ id: cycle.id }))
    expect(closed.data.leftoverCount).toBe(1)
    expect(closed.data.leftoverTasks).toEqual([
      { id: open.id, title: "Open", status: "backlog", category: "debt", points: 1 },
    ])
  })
})

describe("tasks in cycles", () => {
  test("task.cycleId must name an existing cycle that is not closed", async () => {
    expect((await task({ cycleId: "cycle_missing" })).error.code).toBe("not_found")
    const cycle = (await plan()).data.cycle
    expect((await task({ cycleId: cycle.id })).data.task.cycleId).toBe(cycle.id)
    await run(startCycle({ id: cycle.id }))
    await run(closeCycle({ id: cycle.id }))
    expect((await task({ cycleId: cycle.id })).error.code).toBe("cycle_closed")
  })

  test("assigns, moves and unassigns a task", async () => {
    const one = (await plan()).data.cycle
    const two = (await plan({ name: "Sprint 2" })).data.cycle
    const created = (await task()).data.task

    const assigned = await run(assignCycleTask({ taskId: created.id, cycleId: one.id }))
    expect(assigned.data.task.cycleId).toBe(one.id)
    const moved = await run(assignCycleTask({ taskId: created.id, cycleId: two.id }))
    expect(moved.data.task.cycleId).toBe(two.id)
    const removed = await run(assignCycleTask({ taskId: created.id, cycleId: null }))
    expect(removed.data.task.cycleId).toBeUndefined()
    expect((await run(getTask({ id: created.id }))).data.task.cycleId).toBeUndefined()

    expect(
      (await run(assignCycleTask({ taskId: created.id, cycleId: "cycle_x" }))).error.code
    ).toBe("not_found")
  })

  test("deleting a cycle with tasks needs force, which unassigns them", async () => {
    const cycle = (await plan()).data.cycle
    const created = (await task({ cycleId: cycle.id })).data.task

    const refused = await run(deleteCycle({ id: cycle.id }))
    expect(refused.error.code).toBe("cycle_has_tasks")
    expect(refused.error.details.taskCount).toBe(1)

    const deleted = await run(deleteCycle({ id: cycle.id, force: true }))
    expect(deleted.data.detachedTaskIds).toEqual([created.id])
    expect(deleted.data.cycle.deletedAt).toBeString()
    expect((await run(getCycle({ id: cycle.id }))).error.code).toBe("not_found")
    expect((await run(getTask({ id: created.id }))).data.task.cycleId).toBeUndefined()

    const empty = (await plan()).data.cycle
    expect((await run(deleteCycle({ id: empty.id }))).ok).toBe(true)
  })
})

describe("cycle goals", () => {
  test("adds, updates and removes goals with linked epics and tasks", async () => {
    const cycle = (await plan()).data.cycle
    const added = await run(
      addCycleGoal({
        cycleId: cycle.id,
        title: "Ship cycles",
        outcome: "mate plans work",
        taskIds: ["task_1"],
      })
    )
    const goal = added.data.cycle.goals[0]
    expect(goal).toMatchObject({
      title: "Ship cycles",
      outcome: "mate plans work",
      epicIds: [],
      taskIds: ["task_1"],
    })
    expect(goal.id.startsWith("goal_")).toBe(true)

    const updated = await run(
      updateCycleGoal({ cycleId: cycle.id, goalId: goal.id, epicIds: ["epic_1"], title: "Ship it" })
    )
    expect(updated.data.cycle.goals[0]).toMatchObject({
      id: goal.id,
      title: "Ship it",
      epicIds: ["epic_1"],
    })

    expect((await run(removeCycleGoal({ cycleId: cycle.id, goalId: "goal_x" }))).error.code).toBe(
      "not_found"
    )
    const removed = await run(removeCycleGoal({ cycleId: cycle.id, goalId: goal.id }))
    expect(removed.data.cycle.goals).toEqual([])
  })

  test("caps goals per cycle", async () => {
    const cycle = (await plan()).data.cycle
    for (let index = 0; index < 32; index += 1) {
      expect((await run(addCycleGoal({ cycleId: cycle.id, title: `Goal ${index}` }))).ok).toBe(true)
    }
    const overflow = await run(addCycleGoal({ cycleId: cycle.id, title: "One too many" }))
    expect(overflow.error.code).toBe("validation_error")
  })
})
