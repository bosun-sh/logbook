import type { ToolResult } from "@logbook/shared/result.js"
import { Effect } from "effect"
import { CycleRepository, type CycleRepositoryShape } from "./ports.js"
import { DEFAULT_CYCLE_LIST_LIMIT, repositoryError } from "./rules.js"
import type { Cycle, CycleStatus } from "./schema.js"

export type ListCyclesInput = {
  readonly status?: CycleStatus | undefined
  readonly limit?: number | undefined
}

type ListCyclesResult = { readonly items: readonly Cycle[]; readonly hasMore: boolean }

/** Cycles in calendar order (start, then id), at most 200 per call. */
export const listCycles = (
  input: ListCyclesInput
): Effect.Effect<ToolResult<ListCyclesResult>, never, CycleRepositoryShape> =>
  Effect.gen(function* () {
    const repo = yield* CycleRepository
    const cycles = yield* Effect.either(repo.list())
    if (cycles._tag === "Left") return repositoryError(cycles.left)

    const limit =
      input.limit !== undefined && Number.isInteger(input.limit) && input.limit > 0
        ? Math.min(input.limit, DEFAULT_CYCLE_LIST_LIMIT)
        : DEFAULT_CYCLE_LIST_LIMIT
    const matching = cycles.right
      .filter((cycle) => input.status === undefined || cycle.status === input.status)
      .sort(
        (left, right) => left.start.localeCompare(right.start) || left.id.localeCompare(right.id)
      )
    return {
      ok: true,
      data: { items: matching.slice(0, limit), hasMore: matching.length > limit },
    }
  })
