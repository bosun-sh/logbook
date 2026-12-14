import type { ToolResult } from "@logbook/shared/result.js"
import { Effect } from "effect"
import { resolveCycleId } from "./keys.js"
import { CycleRepository, type CycleRepositoryShape } from "./ports.js"
import { type CycleResult, repositoryError } from "./rules.js"

export type GetCycleInput = { readonly id: string }

export const getCycle = (
  input: GetCycleInput
): Effect.Effect<ToolResult<CycleResult>, never, CycleRepositoryShape> =>
  Effect.gen(function* () {
    const repo = yield* CycleRepository
    const cycle = yield* Effect.either(repo.get(yield* resolveCycleId(input.id)))
    if (cycle._tag === "Left") return repositoryError(cycle.left)
    return { ok: true, data: { cycle: cycle.right } }
  })
