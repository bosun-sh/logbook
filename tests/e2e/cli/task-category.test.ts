import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { createTempWorkspace, type TempWorkspace, taskInput } from "../../helpers/temp-workspace.js"

let ws: TempWorkspace

beforeEach(async () => {
  ws = await createTempWorkspace()
})

afterEach(async () => {
  await ws.cleanup()
})

describe("task category", () => {
  test("is set on create, changed on edit, filtered in list", async () => {
    const debt = await ws.cli("task:create", taskInput({ title: "Pay debt", category: "debt" }))
    expect(debt.ok).toBe(true)
    expect(debt.data.task.category).toBe("debt")

    const plain = await ws.cli("task:create", taskInput({ title: "No label" }))
    expect(plain.data.task.category).toBeUndefined()

    const edited = await ws.cli("task:edit", { id: plain.data.task.id, category: "feature" })
    expect(edited.data.task.category).toBe("feature")

    const listed = await ws.cli("task:list", { category: "debt" })
    expect(listed.data.items.map((task: { id: string }) => task.id)).toEqual([debt.data.task.id])
  })

  test("rejects labels with bad length or charset", async () => {
    for (const category of ["", "Debt", "has space", "1st", "x".repeat(33)]) {
      const result = await ws.cli("task:create", taskInput({ category }))
      expect(result.ok).toBe(false)
      expect(result.error.code).toBe("validation_error")
    }
    expect((await ws.cli("task:create", taskInput({ category: "x".repeat(32) }))).ok).toBe(true)
  })

  test("reads tasks stored before categories existed", async () => {
    const storage = join(ws.root, ".logbook", "storage")
    await mkdir(storage, { recursive: true })
    const legacy = {
      id: "task_legacy",
      schemaVersion: "2",
      kind: "task",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      project: "mate",
      milestone: "m1",
      title: "Old",
      description: "",
      definitionOfDone: "Done",
      status: "todo",
      priority: 0,
      phaseModelOverrides: {},
      estimate: { predictedKTokens: 0, complexity: "trivial", fibonacci: 1, confidence: "low" },
      contextEntryIds: [],
      comments: [],
      externalLinks: [],
    }
    await writeFile(join(storage, "tasks.jsonl"), `${JSON.stringify(legacy)}\n`)

    const got = await ws.cli("task:get", { id: "task_legacy" })
    expect(got.ok).toBe(true)
    expect(got.data.task.category).toBeUndefined()
  })
})
