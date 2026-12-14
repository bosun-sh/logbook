import { Effect } from "effect"
import { CycleRepository, type CycleRepositoryShape } from "./ports.js"
import type { Cycle } from "./schema.js"

// LOGBOOK_TASK_KEYS=1 also mints "<group>-c<n>" keys for cycles; the uuid stays the id.
// The "c" keeps them apart from task keys "<group>-<n>". Off by default.
export const cycleKeysOn = (): boolean => process.env.LOGBOOK_TASK_KEYS === "1"

/** A cycle's group is the name prefix before "/" (mate names them "<group>/<name>"). */
export const cycleGroup = (name: string): string | undefined => {
  const slash = name.indexOf("/")
  return slash > 0 ? name.slice(0, slash) : undefined
}

const keyNumber = (key: string | undefined, prefix: string): number => {
  if (key === undefined || !key.startsWith(prefix)) return 0
  const n = Number(key.slice(prefix.length))
  return Number.isInteger(n) ? n : 0
}

// shortcut: n = highest existing key + 1 (tombstones count, so no reuse); not safe against concurrent creators.
export const nextCycleKey = (cycles: readonly Cycle[], group: string): string => {
  const prefix = `${group}-c`
  const max = cycles.reduce((m, c) => Math.max(m, keyNumber(c.key, prefix)), 0)
  return `${prefix}${max + 1}`
}

/** Key or uuid in, uuid out; anything unknown comes back unchanged so the caller's not_found stays. */
export const resolveCycleId = (id: string): Effect.Effect<string, never, CycleRepositoryShape> =>
  Effect.gen(function* () {
    if (id.startsWith("cycle_")) return id
    const cycles = yield* Effect.orElseSucceed(
      (yield* CycleRepository).list(),
      () => [] as readonly Cycle[]
    )
    return cycles.find((cycle) => cycle.key === id)?.id ?? id
  })

/** Fills missing keys, oldest first (uuid breaks ties). Additive and idempotent: never renumbers. */
export const backfillCycleKeys = (): Effect.Effect<void, never, CycleRepositoryShape> =>
  Effect.gen(function* () {
    const repo = yield* CycleRepository
    const cycles = yield* Effect.orElseSucceed(repo.list(), () => [] as readonly Cycle[])
    const missing = cycles
      .filter((c) => c.key === undefined && cycleGroup(c.name) !== undefined)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    const all = [...cycles]
    for (const cycle of missing) {
      const keyed = { ...cycle, key: nextCycleKey(all, cycleGroup(cycle.name) as string) }
      yield* Effect.ignore(repo.update(keyed))
      all[all.indexOf(cycle)] = keyed
    }
  })
