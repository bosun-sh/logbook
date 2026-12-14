import type { ToolResult } from "@logbook/shared/result.js"
import { Effect } from "effect"
import { CycleRepository, type CycleRepositoryShape } from "./ports.js"
import { type CycleResult, repositoryError, resolveCycleRef } from "./rules.js"

export type GetCycleInput = { readonly id: string }

export const getCycle = (
  input: GetCycleInput
): Effect.Effect<ToolResult<CycleResult>, never, CycleRepositoryShape> =>
  Effect.gen(function* () {
    const repo = yield* CycleRepository
    const resolved = yield* resolveCycleRef(input.id)
    if (!resolved.ok) return resolved
    const cycle = yield* Effect.either(repo.get(resolved.data))
    if (cycle._tag === "Left") return repositoryError(cycle.left)
    return { ok: true, data: { cycle: cycle.right } }
  })
