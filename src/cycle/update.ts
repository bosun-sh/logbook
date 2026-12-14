import type { ToolResult } from "@logbook/shared/result.js"
import type { Clock, Effect } from "effect"
import type { CycleRepositoryShape } from "./ports.js"
import { type CycleResult, changeCycleByRef, checkOpen } from "./rules.js"

export type UpdateCycleInput = {
  readonly id: string
  readonly name?: string | undefined
  readonly start?: string | undefined
  readonly end?: string | undefined
  readonly capacity?: Readonly<Record<string, number>> | undefined
  readonly onEarlyFinish?: string | undefined
}

/** Edits the plan of a cycle that is not closed; status moves only through start and close. */
export const updateCycle = (
  input: UpdateCycleInput
): Effect.Effect<ToolResult<CycleResult>, never, CycleRepositoryShape | Clock.Clock> =>
  changeCycleByRef(input.id, (cycle) => {
    const closed = checkOpen(cycle)
    if (closed) return closed
    const { id: _id, ...changes } = input
    return {
      ok: true,
      data: Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)),
    }
  })
