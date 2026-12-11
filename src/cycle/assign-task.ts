import type { ToolResult } from "@logbook/shared/result.js"
import { nowIso } from "@logbook/shared/time.js"
import { TaskRepository } from "@logbook/task/ports.js"
import type { Task } from "@logbook/task/schema.js"
import { type Clock, Effect } from "effect"
import { CycleRepository, type CycleRepositoryShape } from "./ports.js"
import { checkOpen, repositoryError } from "./rules.js"

export type AssignCycleTaskInput = {
  readonly taskId: string
  /** The target cycle, or null to take the task out of its cycle. */
  readonly cycleId: string | null
}

/** Puts a task in a cycle that is not closed, moves it from another one, or unassigns it. */
export const assignCycleTask = (
  input: AssignCycleTaskInput
): Effect.Effect<
  ToolResult<{ readonly task: Task }>,
  never,
  CycleRepositoryShape | TaskRepository | Clock.Clock
> =>
  Effect.gen(function* () {
    if (input.cycleId !== null) {
      const cycle = yield* Effect.either((yield* CycleRepository).get(input.cycleId))
      if (cycle._tag === "Left") return repositoryError(cycle.left)
      const closed = checkOpen(cycle.right)
      if (closed) return closed
    }

    const taskRepo = yield* TaskRepository
    const existing = yield* Effect.either(taskRepo.findById(input.taskId))
    if (existing._tag === "Left") return repositoryError(existing.left)
    if ((existing.right.cycleId ?? null) === input.cycleId) {
      return { ok: true, data: { task: existing.right } }
    }

    const { cycleId: _previous, ...rest } = existing.right
    const task: Task = {
      ...rest,
      updatedAt: yield* nowIso(),
      ...(input.cycleId === null ? {} : { cycleId: input.cycleId }),
    }
    const saved = yield* Effect.either(taskRepo.update(task))
    if (saved._tag === "Left") return repositoryError(saved.left)
    return { ok: true, data: { task } }
  })
