import {
  CategorySchema,
  EntityMetaSchema,
  IsoDateTimeSchema,
  TitleSchema,
} from "@logbook/shared/schema/value-objects.js"
import { z } from "zod"

export const MAX_CYCLE_GOALS = 32
export const MAX_GOAL_LINKS = 200
export const MAX_CAPACITY_CATEGORIES = 16

export const CYCLE_STATUSES = ["planned", "active", "closed"] as const

const NameSchema = TitleSchema.refine((value) => value.trim().length > 0, "name must not be empty")

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`)
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value)
  }, "date must be a real calendar date")

// Percent of the cycle's estimate points per category; the rest is unplanned slack.
export const CycleCapacitySchema = z
  .record(CategorySchema, z.number().int().min(0).max(100))
  .superRefine((capacity, ctx) => {
    const entries = Object.entries(capacity)
    if (entries.length > MAX_CAPACITY_CATEGORIES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `capacity allows at most ${MAX_CAPACITY_CATEGORIES} categories`,
      })
    }
    const total = entries.reduce((sum, [, percent]) => sum + percent, 0)
    if (total > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `capacity percents sum to ${total}, more than 100`,
      })
    }
  })

export const OnEarlyFinishSchema = z
  .string()
  .regex(
    /^(start-next|idle|pull-backlog:[a-z][a-z0-9_-]{0,31})$/,
    "onEarlyFinish must be pull-backlog:<category>, start-next or idle"
  )

const LinkIdsSchema = z.array(z.string().min(1)).max(MAX_GOAL_LINKS)

export const CycleGoalSchema = z
  .object({
    id: z.string().min(1),
    title: NameSchema,
    outcome: z.string(),
    epicIds: LinkIdsSchema,
    taskIds: LinkIdsSchema,
  })
  .strict()

export const CycleSchema = EntityMetaSchema.extend({
  kind: z.literal("cycle"),
  name: NameSchema,
  key: z.string().min(1).optional(),
  start: IsoDateSchema,
  end: IsoDateSchema,
  status: z.enum(CYCLE_STATUSES),
  goals: z.array(CycleGoalSchema).max(MAX_CYCLE_GOALS),
  capacity: CycleCapacitySchema,
  onEarlyFinish: OnEarlyFinishSchema,
  startedAt: IsoDateTimeSchema.optional(),
  closedAt: IsoDateTimeSchema.optional(),
})
  .strict()
  .refine((cycle) => cycle.start <= cycle.end, "start must not be after end")

export type Cycle = z.infer<typeof CycleSchema>
export type CycleGoal = z.infer<typeof CycleGoalSchema>
export type CycleStatus = Cycle["status"]
