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

// n = highest existing key + 1 (tombstones count, so no reuse).
export const nextCycleKey = (cycles: readonly Cycle[], group: string): string => {
  const prefix = `${group}-c`
  const max = cycles.reduce((m, c) => Math.max(m, keyNumber(c.key, prefix)), 0)
  return `${prefix}${max + 1}`
}

/** Key or uuid in, uuid out; an unknown key comes back unchanged so the caller's not_found stays. A failed list fails. */
export const resolveCycleId = (id: string): Effect.Effect<string, unknown, CycleRepositoryShape> =>
  Effect.gen(function* () {
    if (id.startsWith("cycle_")) return id
    const cycles = yield* (yield* CycleRepository).list()
    return cycles.find((cycle) => cycle.key === id)?.id ?? id
  })

/**
 * Fills missing keys, oldest first (uuid breaks ties), and returns the resulting cycles.
 * Additive and idempotent: never renumbers. Runs on the create path only, so reads never write.
 * shortcut: not safe against two processes creating at once; upgrade with a file lock.
 */
export const backfillCycleKeys = (): Effect.Effect<
  readonly Cycle[],
  unknown,
  CycleRepositoryShape
> =>
  Effect.gen(function* () {
    const repo = yield* CycleRepository
    const cycles = yield* repo.list()
    const missing = cycles
      .filter((c) => c.key === undefined && cycleGroup(c.name) !== undefined)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    const all = [...cycles]
    for (const cycle of missing) {
      const keyed = { ...cycle, key: nextCycleKey(all, cycleGroup(cycle.name) as string) }
      yield* repo.update(keyed)
      all[all.indexOf(cycle)] = keyed
    }
    return all
  })
