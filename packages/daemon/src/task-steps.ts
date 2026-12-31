import { join } from "node:path";
import {
  type Event,
  isKind,
  isLive,
  sessionHandle,
  type Task,
  type TaskPendingPrompt,
  type TaskPromptChoice,
  type TaskStep,
  type TaskStepsResponse,
} from "@agnostic/core";
import { harnesses } from "@agnostic/registry";
import type { DaemonContext } from "./app.js";
import { readResult } from "./run-files.js";
import { findTranscriptFile, parseTranscriptSteps } from "./transcript-steps.js";

const PROMPT_GATES = [
  "Hooks need review",
  "Do you trust the contents of this directory",
  "Do you trust the files in this folder",
  "Trust all and continue",
] as const;

const ACTIVITY_LINE =
  /^[•●◦⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏*\s]*((?:Working|Thinking|Running|Explored|Exploring|Searching|Reading|Editing|Waiting|Compiling|Testing)\b[^\n]*)$/i;

/**
 * Builds the chat/steps thread for a task from its transcript file (when the harness exposes one),
 * live tmux gate prompts and activity status, and ledger events.
 */
export async function readTaskSteps(ctx: DaemonContext, task: Task): Promise<TaskStepsResponse> {
  const prompt = task.prompt;
  const result = task.origin === "bot" ? await readResult(ctx.paths, task.id) : null;
  const transcriptDir = transcriptDirFor(ctx.home, task);
  const supported = transcriptDir !== null || task.origin === "bot";
  const sessionId = task.session?.sessionId ?? null;
  const transcriptSteps =
    transcriptDir !== null && sessionId !== null
      ? await stepsFromDir(transcriptDir, sessionId)
      : [];
  const steps =
    transcriptSteps.length > 0 ? transcriptSteps : eventSteps(ctx.ledger.events.forTask(task.id));
  const screen = await captureLiveScreen(ctx, task);
  const pendingPrompt = screen === "" ? null : parsePendingPrompt(screen);
  const activity = screen === "" || pendingPrompt !== null ? null : parseLiveActivity(screen);
  return { taskId: task.id, prompt, supported, steps, result, pendingPrompt, activity };
}

async function captureLiveScreen(ctx: DaemonContext, task: Task): Promise<string> {
  if (!isLive(task.status) || ctx.executor.capturePane === undefined) {
    return "";
  }
  const handle = sessionHandle(task);
  if (handle === null) {
    return "";
  }
  return ctx.executor.capturePane(handle).catch(() => "");
}

/** Extracts the active status line (e.g. "Working (37s)") from the bottom of a live terminal pane. */
export function parseLiveActivity(screen: string): string | null {
  const lines = screen
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 16); i -= 1) {
    const line = lines[i] ?? "";
    const match = ACTIVITY_LINE.exec(line);
    if (match !== null && match[1] !== undefined) {
      return match[1].replace(/\s*·\s*esc to interrupt/i, "").trim();
    }
  }
  return null;
}

/** Pure parser for numbered interactive terminal menus (Hooks review, trust prompts, etc.). */
export function parsePendingPrompt(screen: string): TaskPendingPrompt | null {
  const gate = PROMPT_GATES.find((phrase) => screen.includes(phrase));
  if (gate === undefined) {
    return null;
  }
  const lines = screen
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const gateIdx = lines.findIndex((line) => line.includes(gate));
  const slice = gateIdx >= 0 ? lines.slice(gateIdx, gateIdx + 14) : lines.slice(-14);
  const choices: TaskPromptChoice[] = [];
  const bodyLines: string[] = [];
  for (const line of slice.slice(1)) {
    const cleaned = line.replace(/^[❯>›*•]\s*/, "");
    const match = /^([1-9])\.\s+(.+)$/.exec(cleaned);
    if (match !== null && match[1] !== undefined && match[2] !== undefined) {
      choices.push({ key: match[1], label: `${match[1]}. ${match[2].trim()}` });
    } else if (choices.length === 0 && !/^(enter\b|esc\b)/i.test(cleaned)) {
      bodyLines.push(cleaned);
    }
  }
  return {
    title: slice[0] ?? gate,
    body: bodyLines.join(" ").trim() || "The terminal is waiting for a choice.",
    choices,
  };
}

function transcriptDirFor(home: string, task: Task): string | null {
  const harnessId = task.session?.harness ?? task.profileId.split(":")[0] ?? "";
  const definition = harnesses.find((row) => row.id === harnessId);
  if (definition?.usageSource?.kind !== "transcripts") {
    return null;
  }
  return join(home, definition.usageSource.dir);
}

async function stepsFromDir(dir: string, sessionId: string): Promise<TaskStep[]> {
  const file = await findTranscriptFile(dir, sessionId);
  if (file === null) {
    return [];
  }
  return parseTranscriptSteps(file);
}

function eventSteps(events: Event[]): TaskStep[] {
  return events.slice(-40).map((event) => ({
    id: `event:${event.id}`,
    kind: "event",
    title: eventLabel(event),
    detail: null,
    note: null,
    at: event.ts,
  }));
}

function eventLabel(event: Event): string {
  if (isKind(event, "task.status")) {
    return `Status changed to ${event.payload.to}`;
  }
  switch (event.kind) {
    case "task.created":
      return "Task created";
    case "task.handoff":
      return "Task handed off";
    case "task.adopted":
      return "Session adopted";
    case "session.captured":
      return "Session attached";
    case "outcome.recorded":
      return "Outcome recorded";
    default:
      return event.kind;
  }
}
