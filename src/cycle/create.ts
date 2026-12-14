import { createId } from "@logbook/shared/ids.js"
import type { ToolResult } from "@logbook/shared/result.js"
import { nowIso } from "@logbook/shared/time.js"
import { type Clock, Effect } from "effect"
import { cycleGroup, cycleKeysOn, nextCycleKey } from "./keys.js"
import { CycleRepository, type CycleRepositoryShape } from "./ports.js"
import { type CycleResult, parseCycle, repositoryError } from "./rules.js"

export type CreateCycleInput = {
  readonly name: string
  readonly start: string
  readonly end: string
  readonly capacity?: Readonly<Record<string, number>> | undefined
  readonly onEarlyFinish?: string | undefined
}

export const createCycle = (
  input: CreateCycleInput
): Effect.Effect<ToolResult<CycleResult>, never, CycleRepositoryShape | Clock.Clock> =>
  Effect.gen(function* () {
    const now = yield* nowIso()
    const repo = yield* CycleRepository
    const group = cycleKeysOn() ? cycleGroup(input.name) : undefined
    const key =
      group === undefined
        ? undefined
        : nextCycleKey(yield* Effect.orElseSucceed(repo.list(), () => []), group)
    const parsed = parseCycle({
      id: createId("cycle"),
      schemaVersion: "2",
      kind: "cycle",
      createdAt: now,
      updatedAt: now,
      name: input.name,
      ...(key === undefined ? {} : { key }),
      start: input.start,
      end: input.end,
      status: "planned",
      goals: [],
      capacity: input.capacity ?? {},
      onEarlyFinish: input.onEarlyFinish ?? "idle",
    })
    if (!parsed.ok) return parsed

    const saved = yield* Effect.either(repo.create(parsed.data))
    if (saved._tag === "Left") return repositoryError(saved.left)
    return { ok: true, data: { cycle: parsed.data } }
  })
