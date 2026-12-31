import type { ResumeTaskResponse } from "./daemon-api.js";
import type { Task } from "./task.js";

/** Normalized kinds for a task's chat/steps feed, shared across harnesses and bot runs. */
export type TaskStepKind =
  | "user"
  | "assistant"
  | "thought"
  | "read"
  | "edited"
  | "ran"
  | "tool"
  | "event";

export type TaskStep = {
  id: string;
  kind: TaskStepKind;
  title: string;
  detail: string | null;
  note: string | null;
  at: string;
};

export type TaskPromptChoice = {
  key: string;
  label: string;
};

/** Interactive terminal menu detected on the live pane (e.g. Hooks need review, Trust folder). */
export type TaskPendingPrompt = {
  title: string;
  body: string;
  choices: TaskPromptChoice[];
};

/** What `GET /tasks/:id/steps` returns for the chat/steps thread view. */
export type TaskStepsResponse = {
  taskId: string;
  prompt: string;
  /** True when the harness has a transcript source agn can read or the task is a bot run. */
  supported: boolean;
  steps: TaskStep[];
  result: string | null;
  /** Present when the live terminal is paused on an interactive menu awaiting a keypress. */
  pendingPrompt?: TaskPendingPrompt | null;
  /** Live status line captured from the active terminal (e.g. "Working (37s)"). */
  activity?: string | null;
};

export type SendTaskMessageRequest = {
  text?: string;
  key?: string;
};

export type SendTaskMessageResponse = {
  task: Task;
  via: ResumeTaskResponse["via"];
};
