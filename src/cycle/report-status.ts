import type { ToolResult } from "@logbook/shared/result.js"
import { compareTasksForList } from "@logbook/task/ordering.js"
import { TaskRepository } from "@logbook/task/ports.js"
import type { Task } from "@logbook/task/schema.js"
import { Effect } from "effect"
import { CycleRepository, type CycleRepositoryShape } from "./ports.js"
import { fail, repositoryError } from "./rules.js"
import type { Cycle } from "./schema.js"

export const UNCATEGORIZED = "uncategorized"

export type ReportCycleStatusInput = {
  /** Defaults to the workspace's active cycle. */
  readonly id?: string | undefined
}

type Points = { done: number; inProgress: number; remaining: number; total: number }

export type CategoryStatus = Points & {
  readonly category: string
  /** Planned share of the cycle's points, from the capacity mix (0 when unplanned). */
  readonly capacityPercent: number
  /** Actual share of the cycle's points (canceled tasks excluded). */
  readonly sharePercent: number
  /** Share of the points already started or done; the dispatcher keeps it near capacityPercent. */
  readonly committedPercent: number
}

export type CycleStatusReport = {
  readonly cycle: Pick<Cycle, "id" | "name" | "status" | "start" | "end" | "onEarlyFinish">
  readonly totals: Points
  readonly categories: readonly CategoryStatus[]
  /** The ready task (todo, then backlog) whose category is furthest below its capacity; null when none is left. */
  readonly next: { readonly category: string; readonly taskId: string } | null
}

const IN_PROGRESS: ReadonlySet<Task["status"]> = new Set(["in_progress", "pending_review"])
const READY: ReadonlySet<Task["status"]> = new Set(["todo", "backlog"])

/** Points done, in progress and remaining per category against the cycle's capacity mix. */
export const reportCycleStatus = (
  input: ReportCycleStatusInput
): Effect.Effect<ToolResult<CycleStatusReport>, never, CycleRepositoryShape | TaskRepository> =>
  Effect.gen(function* () {
    const repo = yield* CycleRepository
    const cycles = yield* Effect.either(repo.list())
    if (cycles._tag === "Left") return repositoryError(cycles.left)
    // Match uuid or key on the list already read; no second resolve.
    const cycle = cycles.right.find((candidate) =>
      input.id === undefined
        ? candidate.status === "active"
        : candidate.id === input.id || candidate.key === input.id
    )
    if (cycle === undefined) {
      return input.id === undefined
        ? fail("no_active_cycle", "no cycle is active; pass an id or start one")
        : fail("not_found", `cycle ${input.id} was not found`, { id: input.id })
    }

    const tasks = yield* Effect.either((yield* TaskRepository).findByStatus("*"))
    if (tasks._tag === "Left") return repositoryError(tasks.left)
    const inCycle = tasks.right.filter(
      (task) => task.cycleId === cycle.id && task.status !== "canceled"
    )
    return { ok: true, data: summarize(cycle, inCycle) }
  })

export const summarize = (cycle: Cycle, tasks: readonly Task[]): CycleStatusReport => {
  const byCategory = new Map<string, Points>()
  for (const category of Object.keys(cycle.capacity)) {
    byCategory.set(category, { done: 0, inProgress: 0, remaining: 0, total: 0 })
  }
  const totals: Points = { done: 0, inProgress: 0, remaining: 0, total: 0 }
  for (const task of tasks) {
    const category = task.category ?? UNCATEGORIZED
    const points = byCategory.get(category) ?? { done: 0, inProgress: 0, remaining: 0, total: 0 }
    byCategory.set(category, points)
    const bucket =
      task.status === "done" ? "done" : IN_PROGRESS.has(task.status) ? "inProgress" : "remaining"
    for (const target of [points, totals]) {
      target[bucket] += task.estimate.fibonacci
      target.total += task.estimate.fibonacci
    }
  }
  const committed = totals.done + totals.inProgress
  if (totals.total !== totals.done + totals.inProgress + totals.remaining) {
    throw new Error("cycle status invariant: totals do not add up")
  }

  const categories = [...byCategory]
    .map(([category, points]) => ({
      category,
      ...points,
      capacityPercent: cycle.capacity[category] ?? 0,
      sharePercent: percent(points.total, totals.total),
      committedPercent: percent(points.done + points.inProgress, committed),
    }))
    .sort((left, right) => left.category.localeCompare(right.category))

  const deficit = (status: CategoryStatus) => status.capacityPercent - status.committedPercent
  const ready = tasks
    .filter((task) => READY.has(task.status))
    .sort(
      (left, right) =>
        Number(right.status === "todo") - Number(left.status === "todo") ||
        compareTasksForList(left, right)
    )
  const pick = categories
    .filter((status) => ready.some((task) => (task.category ?? UNCATEGORIZED) === status.category))
    .sort(
      (left, right) => deficit(right) - deficit(left) || left.category.localeCompare(right.category)
    )[0]
  const nextTask =
    pick === undefined
      ? undefined
      : ready.find((task) => (task.category ?? UNCATEGORIZED) === pick.category)

  return {
    cycle: {
      id: cycle.id,
      name: cycle.name,
      status: cycle.status,
      start: cycle.start,
      end: cycle.end,
      onEarlyFinish: cycle.onEarlyFinish,
    },
    totals,
    categories,
    next:
      pick === undefined || nextTask === undefined
        ? null
        : { category: pick.category, taskId: nextTask.id },
  }
}

const percent = (part: number, whole: number): number =>
  whole === 0 ? 0 : Math.round((part / whole) * 1000) / 10
