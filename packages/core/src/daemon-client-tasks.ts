import type { OpenedTaskResponse } from "./changes-api.js";
import type {
  AttachResponse,
  CleanTaskRequest,
  CleanTaskResponse,
  DeleteTaskResponse,
  HandoffTaskRequest,
  HandoffTaskResponse,
  OpenTaskQuery,
  OpenTaskResponse,
  OutcomeResponse,
  ResumeTaskResponse,
  RunTaskRequest,
  TaskListQuery,
  TaskListResponse,
  TaskResponse,
} from "./daemon-api.js";
import type { Json } from "./daemon-transport.js";
import type { EditorId } from "./editor.js";
import type {
  SendTaskMessageRequest,
  SendTaskMessageResponse,
  TaskStepsResponse,
} from "./task-steps-api.js";
import type { TaskUsageResponse } from "./usage-api.js";

export type TaskCalls = {
  listTasks(repoId: string, query?: TaskListQuery): Promise<TaskListResponse>;
  /** Every repo at once, newest first, for `agn status` and the workspace's task list. */
  listAllTasks(query?: TaskListQuery): Promise<TaskListResponse>;
  getTask(id: string): Promise<TaskResponse>;
  runTask(repoId: string, body: RunTaskRequest): Promise<TaskResponse>;
  attachInfo(id: string): Promise<AttachResponse>;
  stopTask(id: string): Promise<TaskResponse>;
  cleanTask(id: string, body: CleanTaskRequest): Promise<CleanTaskResponse>;
  /** Removes the worktree and every row of the task; its usage rows stay with no task id (ADR 037). */
  deleteTask(id: string): Promise<DeleteTaskResponse>;
  resumeTask(id: string): Promise<ResumeTaskResponse>;
  /** Hands the task to another profile: the parent is stopped, the child starts from the note. */
  handoffTask(id: string, body: HandoffTaskRequest): Promise<HandoffTaskResponse>;
  /** Where a task lives and what command opens it there; the caller runs the command. */
  openInfo(id: string, editor?: EditorId): Promise<OpenTaskResponse>;
  /** The daemon spawns the editor itself, for a caller with no terminal (ADR 036 Q4). */
  openTask(id: string, body: OpenTaskQuery): Promise<OpenedTaskResponse>;
  taskUsage(id: string): Promise<TaskUsageResponse>;
  /** What the task cost and what became of its branch; the daemon rechecks the verdict first. */
  taskOutcome(id: string): Promise<OutcomeResponse>;
  /** Normalized chat/steps thread parsed from the harness transcript and task ledger events. */
  taskSteps(id: string): Promise<TaskStepsResponse>;
  /** Delivers a chat reply into the live session or resumes the task with it. */
  sendTaskMessage(id: string, body: SendTaskMessageRequest): Promise<SendTaskMessageResponse>;
};

export function taskCalls(json: Json): TaskCalls {
  const task = (id: string): string => `/tasks/${encodeURIComponent(id)}`;
  return {
    listTasks: (repoId, query) =>
      json<TaskListResponse>("GET", `/repos/${encodeURIComponent(repoId)}/tasks${search(query)}`),
    listAllTasks: (query) => json<TaskListResponse>("GET", `/tasks${search(query)}`),
    getTask: (id) => json<TaskResponse>("GET", task(id)),
    runTask: (repoId, body) =>
      json<TaskResponse>("POST", `/repos/${encodeURIComponent(repoId)}/tasks`, body),
    attachInfo: (id) => json<AttachResponse>("GET", `${task(id)}/attach`),
    stopTask: (id) => json<TaskResponse>("POST", `${task(id)}/stop`),
    cleanTask: (id, body) => json<CleanTaskResponse>("POST", `${task(id)}/clean`, body),
    deleteTask: (id) => json<DeleteTaskResponse>("DELETE", task(id)),
    resumeTask: (id) => json<ResumeTaskResponse>("POST", `${task(id)}/resume`),
    handoffTask: (id, body) => json<HandoffTaskResponse>("POST", `${task(id)}/handoff`, body),
    openInfo: (id, editor) =>
      json<OpenTaskResponse>(
        "GET",
        `${task(id)}/open${editor === undefined ? "" : `?editor=${editor}`}`,
      ),
    openTask: (id, body) => json<OpenedTaskResponse>("POST", `${task(id)}/open`, body),
    taskUsage: (id) => json<TaskUsageResponse>("GET", `${task(id)}/usage`),
    taskOutcome: (id) => json<OutcomeResponse>("GET", `${task(id)}/outcome`),
    taskSteps: (id) => json<TaskStepsResponse>("GET", `${task(id)}/steps`),
    sendTaskMessage: (id, body) =>
      json<SendTaskMessageResponse>("POST", `${task(id)}/message`, body),
  };
}

function search(query: TaskListQuery | undefined): string {
  if (query?.status === undefined || query.status.length === 0) {
    return "";
  }
  return `?status=${query.status.join(",")}`;
}
