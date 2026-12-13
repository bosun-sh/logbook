import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { createMcpServer } from "@logbook/workspace/mcp-server.js"
import { createTempWorkspace, type TempWorkspace, taskInput } from "../../helpers/temp-workspace.js"

let ws: TempWorkspace

beforeEach(async () => {
  ws = await createTempWorkspace()
})

afterEach(async () => {
  await ws.cleanup()
})

const estimate = (fibonacci: number) => ({
  predictedKTokens: 10,
  complexity: "small",
  fibonacci,
  confidence: "high",
})

const move = async (id: string, ...statuses: string[]) => {
  for (const newStatus of statuses) {
    const comment = newStatus === "pending_review" ? { content: "ready" } : undefined
    const result = await ws.cli("task:update", { id, newStatus, ...(comment ? { comment } : {}) })
    expect(result.ok).toBe(true)
  }
}

describe("cycle CLI commands", () => {
  test("plan, fill, start and read the status of a cycle", async () => {
    const created = await ws.cli("cycle:create", {
      name: "Sprint 1",
      start: "2026-12-01",
      end: "2026-12-14",
      capacity: { debt: 30, feature: 70 },
      onEarlyFinish: "pull-backlog:debt",
    })
    expect(created.ok).toBe(true)
    const cycleId = created.data.cycle.id

    const goal = await ws.cli("cycle:goal:add", {
      cycleId,
      title: "Cycles ship",
      outcome: "mate plans",
    })
    const goalId = goal.data.cycle.goals[0].id
    expect((await ws.cli("cycle:goal:update", { cycleId, goalId, outcome: "done" })).ok).toBe(true)

    const feature = await ws.cli(
      "task:create",
      taskInput({ title: "Feature", category: "feature", cycleId, estimate: estimate(8) })
    )
    const debt = await ws.cli(
      "task:create",
      taskInput({ title: "Debt", category: "debt", estimate: estimate(3) })
    )
    const assigned = await ws.cli("cycle:assign:task", { taskId: debt.data.task.id, cycleId })
    expect(assigned.data.task.cycleId).toBe(cycleId)
    const fix = await ws.cli(
      "task:create",
      taskInput({ title: "More debt", category: "debt", cycleId, estimate: estimate(2) })
    )

    const listed = await ws.cli("task:list", { cycleId, category: "debt" })
    expect(listed.data.items.map((task: { id: string }) => task.id).sort()).toEqual(
      [debt.data.task.id, fix.data.task.id].sort()
    )

    expect((await ws.cli("cycle:status", {})).error.code).toBe("no_active_cycle")
    expect((await ws.cli("cycle:start", { id: cycleId })).data.cycle.status).toBe("active")

    await move(feature.data.task.id, "todo", "in_progress")
    const status = await ws.cli("cycle:status", {})
    expect(status.ok).toBe(true)
    expect(status.data.totals).toEqual({ done: 0, inProgress: 8, remaining: 5, total: 13 })
    expect(status.data.categories).toEqual([
      {
        category: "debt",
        done: 0,
        inProgress: 0,
        remaining: 5,
        total: 5,
        capacityPercent: 30,
        sharePercent: 38.5,
        committedPercent: 0,
      },
      {
        category: "feature",
        done: 0,
        inProgress: 8,
        remaining: 0,
        total: 8,
        capacityPercent: 70,
        sharePercent: 61.5,
        committedPercent: 100,
      },
    ])
    // debt is 30 points under its share of committed work, so it goes next
    expect(status.data.next.category).toBe("debt")

    const listedCycles = await ws.cli("cycle:list", { status: "active" })
    expect(listedCycles.data.items).toHaveLength(1)

    const closed = await ws.cli("cycle:close", { id: cycleId })
    expect(closed.data.leftoverCount).toBe(3)
    expect((await ws.cli("cycle:goal:remove", { cycleId, goalId })).error.code).toBe("cycle_closed")
    expect((await ws.cli("cycle:delete", { id: cycleId })).error.code).toBe("cycle_has_tasks")
    expect((await ws.cli("cycle:delete", { id: cycleId, force: true })).ok).toBe(true)
  })

  test("next is null once no ready task is left", async () => {
    const cycleId = (
      await ws.cli("cycle:create", { name: "S", start: "2026-12-01", end: "2026-12-02" })
    ).data.cycle.id
    await ws.cli("cycle:start", { id: cycleId })
    const only = await ws.cli("task:create", taskInput({ cycleId }))
    expect((await ws.cli("cycle:status", { id: cycleId })).data.next).toEqual({
      category: "uncategorized",
      taskId: only.data.task.id,
    })
    await move(only.data.task.id, "todo", "in_progress")
    expect((await ws.cli("cycle:status", {})).data.next).toBeNull()
  })
})

describe("cycle MCP tools", () => {
  test("are listed with schemas and validate input", async () => {
    const server = createMcpServer()
    const listed = (await server.dispatch("tools/list", {})) as { tools: Array<{ name: string }> }
    const names = listed.tools.map((tool) => tool.name)
    expect(names).toEqual(
      expect.arrayContaining([
        "cycle.create",
        "cycle.get",
        "cycle.list",
        "cycle.update",
        "cycle.start",
        "cycle.close",
        "cycle.delete",
        "cycle.assign.task",
        "cycle.goal.add",
        "cycle.goal.update",
        "cycle.goal.remove",
        "cycle.status",
      ])
    )

    const rejected = (await server.dispatch("tools/call", {
      name: "cycle.create",
      arguments: { name: "S", start: "tomorrow", end: "2026-12-02" },
    })) as { content: Array<{ text: string }> }
    expect(JSON.parse(rejected.content[0]?.text ?? "{}").ok).toBe(false)
  })
})
