// The in-process library: the same tools the CLI runs, on the same files, without spawning a process.
import type { OhtoolsError, RunResult, RuntimeOptions } from "@bosun-sh/ohtools"
import type { AssignCycleTaskInput } from "@logbook/cycle/assign-task.js"
import type { CreateCycleInput } from "@logbook/cycle/create.js"
import type { DeleteCycleInput } from "@logbook/cycle/delete.js"
import type {
  AddCycleGoalInput,
  RemoveCycleGoalInput,
  UpdateCycleGoalInput,
} from "@logbook/cycle/edit-goals.js"
import type { ListCyclesInput } from "@logbook/cycle/list.js"
import type { CycleStatusReport, ReportCycleStatusInput } from "@logbook/cycle/report-status.js"
import type { Cycle } from "@logbook/cycle/schema.js"
import type { UpdateCycleInput } from "@logbook/cycle/update.js"
import type { CreateEpicInput } from "@logbook/epic/create.js"
import type { DeleteEpicInput } from "@logbook/epic/delete.js"
import type { ListEpicsInput } from "@logbook/epic/list.js"
import type { Epic } from "@logbook/epic/schema.js"
import type { UpdateEpicInput } from "@logbook/epic/update.js"
import { toToolResult } from "@logbook/plugin/results.js"
import type { ToolResult } from "@logbook/shared/result.js"
import type { CreateStoryInput } from "@logbook/story/create.js"
import type { DeleteStoryInput } from "@logbook/story/delete.js"
import type { ListStoriesInput } from "@logbook/story/list.js"
import type { Story } from "@logbook/story/schema.js"
import type { UpdateStoryInput } from "@logbook/story/update.js"
import type { CreateTaskInput } from "@logbook/task/create.js"
import type { EditTaskInput } from "@logbook/task/edit.js"
import type { EstimateTaskInput } from "@logbook/task/estimate.js"
import type { ListTasksInput } from "@logbook/task/list.js"
import type { Task } from "@logbook/task/schema.js"
import type { TaskUpdateCommentInput, UpdateTaskStatusInput } from "@logbook/task/update.js"
import { Effect } from "effect"
import { makeLogbookLayer } from "./layers.js"
import { createLogbookApp } from "./ohtools-app.js"

/** Retry-safe mutations (see docs/operation-identity.md) take an optional operationId, as over the CLI. */
type WithOperationId<T> = T & { readonly operationId?: string | undefined }
type Page<T> = {
  readonly items: readonly T[]
  readonly hasMore: boolean
  readonly nextCursor?: string
}
type Call<I, O> = (input: I) => Promise<ToolResult<O>>

export type LogbookWorkspace = {
  readonly root: string
  readonly tasks: {
    readonly create: Call<WithOperationId<CreateTaskInput>, { task: Task }>
    readonly get: Call<{ readonly id: string }, { task: Task }>
    readonly list: Call<ListTasksInput, Page<Task>>
    readonly edit: Call<WithOperationId<EditTaskInput>, { task: Task }>
    /** Moves a task through its lifecycle, optionally with a comment. */
    readonly updateStatus: Call<WithOperationId<UpdateTaskStatusInput>, { task: Task }>
    /** Adds a comment without moving the task. */
    readonly comment: Call<{ readonly id: string } & TaskUpdateCommentInput, { task: Task }>
    readonly estimate: Call<WithOperationId<EstimateTaskInput>, unknown>
  }
  readonly epics: {
    readonly create: Call<WithOperationId<CreateEpicInput>, { epic: Epic }>
    readonly get: Call<{ readonly id: string }, { epic: Epic }>
    readonly list: Call<ListEpicsInput, Page<Epic>>
    readonly update: Call<UpdateEpicInput, { epic: Epic }>
    readonly delete: Call<DeleteEpicInput, { epic: Epic }>
  }
  readonly stories: {
    readonly create: Call<WithOperationId<CreateStoryInput>, { story: Story }>
    readonly get: Call<{ readonly id: string }, { story: Story }>
    readonly list: Call<ListStoriesInput, Page<Story>>
    readonly update: Call<UpdateStoryInput, { story: Story }>
    readonly delete: Call<DeleteStoryInput, { story: Story }>
  }
  readonly cycles: {
    readonly create: Call<CreateCycleInput, { cycle: Cycle }>
    readonly get: Call<{ readonly id: string }, { cycle: Cycle }>
    readonly list: Call<ListCyclesInput, Page<Cycle>>
    readonly update: Call<UpdateCycleInput, { cycle: Cycle }>
    readonly start: Call<{ readonly id: string }, { cycle: Cycle }>
    readonly close: Call<
      { readonly id: string },
      {
        cycle: Cycle
        leftoverCount: number
        leftoverTasks: readonly Pick<Task, "id" | "title" | "status" | "category">[]
      }
    >
    readonly delete: Call<DeleteCycleInput, { cycle: Cycle; detachedTaskIds: readonly string[] }>
    readonly assignTask: Call<AssignCycleTaskInput, { task: Task }>
    readonly addGoal: Call<AddCycleGoalInput, { cycle: Cycle }>
    readonly updateGoal: Call<UpdateCycleGoalInput, { cycle: Cycle }>
    readonly removeGoal: Call<RemoveCycleGoalInput, { cycle: Cycle }>
    readonly status: Call<ReportCycleStatusInput, CycleStatusReport>
  }
}

/**
 * Opens the logbook workspace at `root` (the directory holding `.logbook/`). Every call returns the
 * same `{ ok, data } | { ok, error }` envelope as the CLI and never throws for a domain error.
 */
export const openWorkspace = (root: string): LogbookWorkspace => {
  const runtime = createLogbookApp().runtime({
    layer: makeLogbookLayer(root) as unknown as NonNullable<RuntimeOptions["layer"]>,
  })
  const call =
    <I, O>(toolId: string): Call<I, O> =>
    async (input) => {
      const exit = await Effect.runPromiseExit(
        runtime.run({ toolId, input }) as unknown as Effect.Effect<
          RunResult<unknown>,
          OhtoolsError,
          never
        >
      )
      if (exit._tag === "Failure") {
        return { ok: false, error: { code: "adapter_error", message: `${toolId} failed to run.` } }
      }
      return toToolResult(exit.value.output, exit.value.warnings) as ToolResult<O>
    }

  const getTask = call<{ readonly id: string }, { task: Task }>("task.get")
  const updateStatus = call<WithOperationId<UpdateTaskStatusInput>, { task: Task }>("task.update")

  return {
    root,
    tasks: {
      create: call("task.create"),
      get: getTask,
      list: call("task.list"),
      edit: call("task.edit"),
      updateStatus,
      comment: async ({ id, ...comment }) => {
        const current = await getTask({ id })
        if (!current.ok) return current
        return updateStatus({ id, newStatus: current.data.task.status, comment })
      },
      estimate: call("task.estimate"),
    },
    epics: {
      create: call("epic.create"),
      get: call("epic.get"),
      list: call("epic.list"),
      update: call("epic.update"),
      delete: call("epic.delete"),
    },
    stories: {
      create: call("story.create"),
      get: call("story.get"),
      list: call("story.list"),
      update: call("story.update"),
      delete: call("story.delete"),
    },
    cycles: {
      create: call("cycle.create"),
      get: call("cycle.get"),
      list: call("cycle.list"),
      update: call("cycle.update"),
      start: call("cycle.start"),
      close: call("cycle.close"),
      delete: call("cycle.delete"),
      assignTask: call("cycle.assign.task"),
      addGoal: call("cycle.goal.add"),
      updateGoal: call("cycle.goal.update"),
      removeGoal: call("cycle.goal.remove"),
      status: call("cycle.status"),
    },
  }
}
