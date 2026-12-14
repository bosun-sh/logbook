import { afterEach, describe, expect, test } from "bun:test"
import { createTask } from "@logbook/task/create.js"
import type { TaskRepository as TaskRepositoryPort } from "@logbook/task/ports.js"
import { TaskRepository } from "@logbook/task/ports.js"
import type { Task } from "@logbook/task/schema.js"
import { Effect, Layer } from "effect"

const store = new Map<string, Task>()
const save = (t: Task) => {
  store.set(t.id, t)
  return Effect.succeed(undefined)
}
const repo = {
  findById: (id: string) => Effect.fail({ _tag: "not_found", message: id, id }),
  findByStatus: () => Effect.succeed([...store.values()]),
  save,
  update: save,
}
const layer = Layer.succeed(TaskRepository, repo as unknown as TaskRepositoryPort)

const create = (project: string) =>
  Effect.runPromise(
    Effect.provide(
      createTask({
        title: "t",
        description: "d",
        definitionOfDone: "done",
        project,
        milestone: "m",
      }),
      layer
    ) as Effect.Effect<{ ok: boolean; data?: { task: Task } }, never>
  ).then((r) => r.data?.task.id)

afterEach(() => {
  store.clear()
  Reflect.deleteProperty(process.env, "LOGBOOK_TASK_KEYS")
})

describe("task keys", () => {
  test("default ids stay task_<uuid>", async () => {
    expect(await create("bosun")).toMatch(/^task_[0-9a-f]{32}$/)
  })

  test("LOGBOOK_TASK_KEYS=1 mints <group>-<n>, per group, never reusing a number", async () => {
    process.env.LOGBOOK_TASK_KEYS = "1"
    expect(await create("bosun")).toBe("bosun-1")
    expect(await create("bosun")).toBe("bosun-2")
    expect(await create("other")).toBe("other-1")
    const t = store.get("bosun-2") as Task
    store.set("bosun-2", { ...t, deletedAt: "2026-01-01T00:00:00.000Z" } as Task)
    expect(await create("bosun")).toBe("bosun-3")
  })

  test("ignores legacy uuid ids when numbering", async () => {
    process.env.LOGBOOK_TASK_KEYS = "1"
    store.set("task_00000000000000000000000000000001", {
      id: "task_00000000000000000000000000000001",
      project: "bosun",
    } as Task)
    expect(await create("bosun")).toBe("bosun-1")
  })
})
