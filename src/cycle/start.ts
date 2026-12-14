import type { ToolResult } from "@logbook/shared/result.js"
import { nowIso } from "@logbook/shared/time.js"
import { type Clock, Effect } from "effect"
import { CycleRepository, type CycleRepositoryShape } from "./ports.js"
import {
  type CycleResult,
  changeCycle,
  checkTransition,
  fail,
  repositoryError,
  resolveCycleRef,
} from "./rules.js"

export type StartCycleInput = { readonly id: string }

/** planned -> active. A workspace has at most one active cycle. */
export const startCycle = (
  input: StartCycleInput
): Effect.Effect<ToolResult<CycleResult>, never, CycleRepositoryShape | Clock.Clock> =>
  Effect.gen(function* () {
    const resolved = yield* resolveCycleRef(input.id)
    if (!resolved.ok) return resolved
    const id = resolved.data
    const repo = yield* CycleRepository
    const cycles = yield* Effect.either(repo.list())
    if (cycles._tag === "Left") return repositoryError(cycles.left)
    const active = cycles.right.find((cycle) => cycle.status === "active" && cycle.id !== id)
    if (active !== undefined) {
      return fail("active_cycle_exists", `cycle ${active.id} is already active; close it first`, {
        id,
        activeCycleId: active.id,
      })
    }

    const now = yield* nowIso()
    return yield* changeCycle(
      id,
      (cycle) =>
        checkTransition(cycle, "active") ?? { ok: true, data: { status: "active", startedAt: now } }
    )
  })
