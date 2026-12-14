import type { ToolResult } from "@logbook/shared/result.js"
import { nowIso } from "@logbook/shared/time.js"
import { type Clock, Effect } from "effect"
import { resolveCycleId } from "./keys.js"
import { CycleRepository, type CycleRepositoryShape } from "./ports.js"
import { type Cycle, CycleSchema, type CycleStatus } from "./schema.js"

export const DEFAULT_CYCLE_LIST_LIMIT = 200

// The only moves a cycle makes: planned -> active -> closed.
const NEXT_STATUS: Readonly<Record<CycleStatus, CycleStatus | undefined>> = {
  planned: "active",
  active: "closed",
  closed: undefined,
}

export type CycleResult = { readonly cycle: Cycle }

export const fail = (
  code: string,
  message: string,
  details?: Record<string, unknown>
): ToolResult<never> => ({
  ok: false,
  error: { code, message, ...(details === undefined ? {} : { details }) },
})

export const repositoryError = (cause: unknown): ToolResult<never> => {
  if (typeof cause === "object" && cause !== null && "_tag" in cause) {
    const tagged = cause as Record<string, unknown>
    const details = Object.fromEntries(
      Object.entries(tagged).filter(([key]) => key !== "_tag" && key !== "message")
    )
    return fail(
      String(tagged._tag),
      typeof tagged.message === "string" ? tagged.message : "repository operation failed",
      Object.keys(details).length === 0 ? undefined : details
    )
  }
  return fail("storage_error", "repository operation failed")
}

export const parseCycle = (candidate: unknown): ToolResult<Cycle> => {
  const parsed = CycleSchema.safeParse(candidate)
  if (parsed.success) return { ok: true, data: parsed.data }
  const issues = parsed.error.issues.map((issue) => issue.message)
  return fail("validation_error", issues[0] ?? "validation failed", { issues })
}

export const checkTransition = (cycle: Cycle, to: CycleStatus): ToolResult<never> | null =>
  NEXT_STATUS[cycle.status] === to
    ? null
    : fail("transition_not_allowed", `cycle cannot move from ${cycle.status} to ${to}`, {
        id: cycle.id,
        from: cycle.status,
        to,
      })

export const checkOpen = (cycle: Cycle): ToolResult<never> | null =>
  cycle.status === "closed"
    ? fail("cycle_closed", `cycle ${cycle.id} is closed`, { id: cycle.id })
    : null

/** resolveCycleId as a tool result: a failed list is a repository error, not a not_found. */
export const resolveCycleRef = (
  id: string
): Effect.Effect<ToolResult<string>, never, CycleRepositoryShape> =>
  Effect.map(Effect.either(resolveCycleId(id)), (r) =>
    r._tag === "Left" ? repositoryError(r.left) : { ok: true, data: r.right }
  )

/** Loads a cycle by uuid (callers resolve keys first), applies `change`, validates and saves it with a fresh updatedAt. */
export const changeCycle = (
  id: string,
  change: (cycle: Cycle) => ToolResult<Record<string, unknown>>
): Effect.Effect<ToolResult<CycleResult>, never, CycleRepositoryShape | Clock.Clock> =>
  Effect.gen(function* () {
    const repo = yield* CycleRepository
    const existing = yield* Effect.either(repo.get(id))
    if (existing._tag === "Left") return repositoryError(existing.left)

    const changed = change(existing.right)
    if (!changed.ok) return changed

    const now = yield* nowIso()
    const parsed = parseCycle({ ...existing.right, ...changed.data, updatedAt: now })
    if (!parsed.ok) return parsed

    const saved = yield* Effect.either(repo.update(parsed.data))
    if (saved._tag === "Left") return repositoryError(saved.left)
    return { ok: true, data: { cycle: parsed.data } }
  })

/** changeCycle for a caller holding a key or uuid: resolves it once, then changes. */
export const changeCycleByRef = (
  ref: string,
  change: (cycle: Cycle) => ToolResult<Record<string, unknown>>
): Effect.Effect<ToolResult<CycleResult>, never, CycleRepositoryShape | Clock.Clock> =>
  Effect.flatMap(resolveCycleRef(ref), (id) =>
    id.ok ? changeCycle(id.data, change) : Effect.succeed(id)
  )
