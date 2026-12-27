import type { ToolResult } from "@logbook/shared/result.js"
import { nowIso } from "@logbook/shared/time.js"
import { TaskRepository } from "@logbook/task/ports.js"
import { type Clock, Effect } from "effect"
import { CycleRepository, type CycleRepositoryShape } from "./ports.js"
import { fail, repositoryError, resolveCycleRef } from "./rules.js"
import type { Cycle } from "./schema.js"

export type DeleteCycleInput = {
  readonly id: string
  readonly force?: boolean | undefined
}

type DeleteCycleResult = { readonly cycle: Cycle; readonly detachedTaskIds: readonly string[] }

/** Tombstones a cycle. With tasks still assigned it needs `force`, which unassigns them first. */
export const deleteCycle = (
  input: DeleteCycleInput
): Effect.Effect<
  ToolResult<DeleteCycleResult>,
  never,
  CycleRepositoryShape | TaskRepository | Clock.Clock
> =>
  Effect.gen(function* () {
    const resolved = yield* resolveCycleRef(input.id)
    if (!resolved.ok) return resolved
    const id = resolved.data
    const repo = yield* CycleRepository
    const existing = yield* Effect.either(repo.get(id))
    if (existing._tag === "Left") return repositoryError(existing.left)

    const taskRepo = yield* TaskRepository
    const tasks = yield* Effect.either(taskRepo.findByStatus("*"))
    if (tasks._tag === "Left") return repositoryError(tasks.left)
    const assigned = tasks.right.filter((task) => task.cycleId === id)
    if (assigned.length > 0 && input.force !== true) {
      return fail(
        "cycle_has_tasks",
        `cycle ${id} has ${assigned.length} tasks; pass force to unassign them`,
        {
          id,
          taskCount: assigned.length,
        }
      )
    }

    const now = yield* nowIso()
    for (const task of assigned) {
      const { cycleId: _cycleId, ...rest } = task
      const saved = yield* Effect.either(taskRepo.update({ ...rest, updatedAt: now }))
      if (saved._tag === "Left") return repositoryError(saved.left)
    }

    const deleted = yield* Effect.either(repo.tombstone(id))
    if (deleted._tag === "Left") return repositoryError(deleted.left)
    return {
      ok: true,
      data: { cycle: deleted.right, detachedTaskIds: assigned.map((task) => task.id) },
    }
  })
