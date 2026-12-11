import { Context, type Effect } from "effect"
import type { Cycle } from "./schema.js"

export type CycleRepositoryShape = {
  create(cycle: Cycle): Effect.Effect<Cycle, unknown>
  get(id: string): Effect.Effect<Cycle, unknown>
  list(): Effect.Effect<readonly Cycle[], unknown>
  update(cycle: Cycle): Effect.Effect<Cycle, unknown>
  tombstone(id: string): Effect.Effect<Cycle, unknown>
}

export const CycleRepository = Context.GenericTag<CycleRepositoryShape>("CycleRepository")
