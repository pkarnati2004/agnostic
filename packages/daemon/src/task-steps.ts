import { join } from "node:path";
import {
  type Event,
  isKind,
  type Task,
  type TaskStep,
  type TaskStepsResponse,
} from "@agnostic/core";
import { harnesses } from "@agnostic/registry";
import type { DaemonContext } from "./app.js";
import { readResult } from "./run-files.js";
import { findTranscriptFile, parseTranscriptSteps } from "./transcript-steps.js";

/**
 * Builds the chat/steps thread for a task from its transcript file (when the harness exposes one)
 * and ledger events, plus the unattended run result when the task is a bot run.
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
  return { taskId: task.id, prompt, supported, steps, result };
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
