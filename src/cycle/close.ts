import type { ToolResult } from "@logbook/shared/result.js"
import { nowIso } from "@logbook/shared/time.js"
import { TaskRepository } from "@logbook/task/ports.js"
import type { Task } from "@logbook/task/schema.js"
import { type Clock, Effect } from "effect"
import type { CycleRepositoryShape } from "./ports.js"
import { changeCycle, checkTransition, repositoryError, resolveCycleRef } from "./rules.js"
import type { Cycle } from "./schema.js"

const MAX_LEFTOVERS_REPORTED = 200

export type CloseCycleInput = { readonly id: string }

type LeftoverTask = Pick<Task, "id" | "title" | "status" | "category"> & { readonly points: number }

type CloseCycleResult = {
  readonly cycle: Cycle
  readonly leftoverCount: number
  readonly leftoverTasks: readonly LeftoverTask[]
}

/** active -> closed. Reports the cycle's tasks that are neither done nor canceled; they stay assigned. */
export const closeCycle = (
  input: CloseCycleInput
): Effect.Effect<
  ToolResult<CloseCycleResult>,
  never,
  CycleRepositoryShape | TaskRepository | Clock.Clock
> =>
  Effect.gen(function* () {
    const resolved = yield* resolveCycleRef(input.id)
    if (!resolved.ok) return resolved
    const id = resolved.data
    const now = yield* nowIso()
    const closed = yield* changeCycle(
      id,
      (cycle) =>
        checkTransition(cycle, "closed") ?? { ok: true, data: { status: "closed", closedAt: now } }
    )
    if (!closed.ok) return closed

    const tasks = yield* Effect.either((yield* TaskRepository).findByStatus("*"))
    if (tasks._tag === "Left") return repositoryError(tasks.left)
    const leftovers = tasks.right.filter(
      (task) => task.cycleId === id && task.status !== "done" && task.status !== "canceled"
    )
    return {
      ok: true,
      data: {
        cycle: closed.data.cycle,
        leftoverCount: leftovers.length,
        leftoverTasks: leftovers.slice(0, MAX_LEFTOVERS_REPORTED).map((task) => ({
          id: task.id,
          title: task.title,
          status: task.status,
          ...(task.category === undefined ? {} : { category: task.category }),
          points: task.estimate.fibonacci,
        })),
      },
    }
  })
