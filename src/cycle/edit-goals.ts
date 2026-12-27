import { createId } from "@logbook/shared/ids.js"
import type { ToolResult } from "@logbook/shared/result.js"
import type { Clock, Effect } from "effect"
import type { CycleRepositoryShape } from "./ports.js"
import { type CycleResult, changeCycleByRef, checkOpen, fail } from "./rules.js"
import type { Cycle, CycleGoal } from "./schema.js"

export type AddCycleGoalInput = {
  readonly cycleId: string
  readonly title: string
  readonly outcome?: string | undefined
  readonly epicIds?: readonly string[] | undefined
  readonly taskIds?: readonly string[] | undefined
}

export type UpdateCycleGoalInput = {
  readonly cycleId: string
  readonly goalId: string
  readonly title?: string | undefined
  readonly outcome?: string | undefined
  readonly epicIds?: readonly string[] | undefined
  readonly taskIds?: readonly string[] | undefined
}

export type RemoveCycleGoalInput = { readonly cycleId: string; readonly goalId: string }

type Effects = Effect.Effect<ToolResult<CycleResult>, never, CycleRepositoryShape | Clock.Clock>

export const addCycleGoal = (input: AddCycleGoalInput): Effects =>
  changeCycleByRef(input.cycleId, (cycle) => {
    const goal: CycleGoal = {
      id: createId("goal"),
      title: input.title,
      outcome: input.outcome ?? "",
      epicIds: [...(input.epicIds ?? [])],
      taskIds: [...(input.taskIds ?? [])],
    }
    return checkOpen(cycle) ?? { ok: true, data: { goals: [...cycle.goals, goal] } }
  })

export const updateCycleGoal = (input: UpdateCycleGoalInput): Effects =>
  editGoals(input.cycleId, input.goalId, (goal) => [
    {
      ...goal,
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.outcome === undefined ? {} : { outcome: input.outcome }),
      ...(input.epicIds === undefined ? {} : { epicIds: [...input.epicIds] }),
      ...(input.taskIds === undefined ? {} : { taskIds: [...input.taskIds] }),
    },
  ])

export const removeCycleGoal = (input: RemoveCycleGoalInput): Effects =>
  editGoals(input.cycleId, input.goalId, () => [])

const editGoals = (
  cycleId: string,
  goalId: string,
  replace: (goal: CycleGoal) => readonly CycleGoal[]
): Effects =>
  changeCycleByRef(cycleId, (cycle: Cycle) => {
    const closed = checkOpen(cycle)
    if (closed) return closed
    const goal = cycle.goals.find((candidate) => candidate.id === goalId)
    if (goal === undefined) {
      return fail("not_found", `goal ${goalId} was not found in cycle ${cycleId}`, {
        id: goalId,
        cycleId,
      })
    }
    return {
      ok: true,
      data: {
        goals: cycle.goals.flatMap((candidate) =>
          candidate.id === goalId ? replace(candidate) : [candidate]
        ),
      },
    }
  })
