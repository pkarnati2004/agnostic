import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { TaskStep, TaskStepKind } from "@agnostic/core";

const MAX_STEPS = 240;
const MAX_DETAIL = 320;
const MAX_MESSAGE = 4000;
const MAX_FILE_BYTES = 12 * 1024 * 1024;

type RawRecord = Record<string, unknown>;

/** Finds the first `.jsonl` transcript whose basename contains `sessionId`, up to 4 levels deep. */
export async function findTranscriptFile(dir: string, sessionId: string): Promise<string | null> {
  return walk(dir, sessionId, 0);
}

async function walk(dir: string, sessionId: string, depth: number): Promise<string | null> {
  if (depth > 4) {
    return null;
  }
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => null);
  if (entries === null) {
    return null;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isFile() && entry.name.endsWith(".jsonl") && entry.name.includes(sessionId)) {
      return full;
    }
    if (entry.isDirectory() && !entry.name.startsWith(".")) {
      const found = await walk(full, sessionId, depth + 1);
      if (found !== null) {
        return found;
      }
    }
  }
  return null;
}

/** Parses normalized chat and tool steps from a transcript JSONL file (tail-bounded). */
export async function parseTranscriptSteps(file: string): Promise<TaskStep[]> {
  const text = await readFile(file, "utf8").catch(() => null);
  if (text === null || Buffer.byteLength(text, "utf8") > MAX_FILE_BYTES) {
    return [];
  }
  const steps: TaskStep[] = [];
  const prefix = basename(file, ".jsonl");
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const raw = parseJson(lines[i] ?? "");
    if (raw === null) {
      continue;
    }
    const at = typeof raw.timestamp === "string" ? raw.timestamp : "";
    extractMessageBlocks(raw, `${prefix}:${i}`, at, steps);
    extractPayloadRecord(raw, `${prefix}:${i}`, at, steps);
  }
  return steps.slice(-MAX_STEPS);
}

function extractMessageBlocks(raw: RawRecord, id: string, at: string, out: TaskStep[]): void {
  const type = raw.type;
  if (type !== "user" && type !== "assistant") {
    return;
  }
  const msg = asRecord(raw.message);
  const content = msg?.content;
  if (typeof content === "string") {
    pushText(out, id, type, content, at);
    return;
  }
  if (!Array.isArray(content)) {
    return;
  }
  for (let j = 0; j < content.length; j += 1) {
    const block = asRecord(content[j]);
    if (block === null) {
      continue;
    }
    extractBlock(block, `${id}:${j}`, type, at, out);
  }
}

function extractBlock(
  block: RawRecord,
  id: string,
  role: "user" | "assistant",
  at: string,
  out: TaskStep[],
): void {
  if (block.type === "text" && typeof block.text === "string") {
    pushText(out, id, role, block.text, at);
  } else if (block.type === "thinking" && typeof block.thinking === "string") {
    const snippet = clip(block.thinking);
    if (snippet !== "") {
      out.push({ id, kind: "thought", title: "Thought", detail: snippet, note: null, at });
    }
  } else if (block.type === "tool_use" && typeof block.name === "string") {
    const input = asRecord(block.input);
    out.push(toolStep(id, block.name, summarizeInput(input), at));
  }
}

function extractPayloadRecord(raw: RawRecord, id: string, at: string, out: TaskStep[]): void {
  const payload = asRecord(raw.payload);
  if (payload === null) {
    return;
  }
  if (payload.type === "user_message" && typeof payload.message === "string") {
    pushText(out, id, "user", payload.message, at);
    return;
  }
  if (payload.type === "agent_message" && typeof payload.message === "string") {
    pushText(out, id, "assistant", payload.message, at);
    return;
  }
  if (payload.type === "function_call" && typeof payload.name === "string") {
    const argText = typeof payload.arguments === "string" ? payload.arguments : "";
    out.push(toolStep(id, payload.name, summarizeInput(parseJson(argText)) ?? clip(argText), at));
    return;
  }
  if (payload.type === "custom_tool_call" && typeof payload.name === "string") {
    const inputText = typeof payload.input === "string" ? payload.input : "";
    out.push(toolStep(id, payload.name, clip(inputText), at));
    return;
  }
  if (payload.type === "reasoning" && Array.isArray(payload.summary)) {
    for (let j = 0; j < payload.summary.length; j += 1) {
      const part = asRecord(payload.summary[j]);
      if (part !== null && typeof part.text === "string") {
        const snippet = clip(part.text);
        if (snippet !== "") {
          out.push({
            id: `${id}:${j}`,
            kind: "thought",
            title: "Thought",
            detail: snippet,
            note: null,
            at,
          });
        }
      }
    }
    return;
  }
  if (payload.type === "message" && Array.isArray(payload.content)) {
    if (payload.role !== "user" && payload.role !== "assistant") {
      return;
    }
    const role = payload.role;
    for (let j = 0; j < payload.content.length; j += 1) {
      const part = asRecord(payload.content[j]);
      if (part !== null && typeof part.text === "string") {
        pushText(out, `${id}:${j}`, role, part.text, at);
      }
    }
  }
}

function pushText(
  out: TaskStep[],
  id: string,
  kind: "user" | "assistant",
  rawText: string,
  at: string,
): void {
  const clean = rawText.trim();
  if (clean === "" || (kind === "user" && isInjectedPrompt(clean))) {
    return;
  }
  // Avoid exact consecutive duplicates when a transcript emits both event_msg and response_item.
  const prev = out.at(-1);
  if (prev !== undefined && prev.kind === kind && prev.detail === clean.slice(0, MAX_MESSAGE)) {
    return;
  }
  const firstLine = clean.split("\n")[0] ?? clean;
  out.push({
    id,
    kind,
    title: clip(firstLine, 120),
    detail: clean.slice(0, MAX_MESSAGE),
    note: null,
    at,
  });
}

/** Skips system/environment context blocks and agn's own `# Task <id>: ... ## Spec` wrapper. */
function isInjectedPrompt(text: string): boolean {
  if (/^# Task [a-z0-9]+:/i.test(text) && text.includes("## Spec")) {
    return true;
  }
  return (
    /^<(?:environment_context|permissions|collaboration_mode|INSTRUCTIONS|user_instructions)\b/i.test(
      text,
    ) || text.startsWith("# AGENTS.md instructions for ")
  );
}

function toolStep(id: string, name: string, detail: string | null, at: string): TaskStep {
  return { id, kind: classifyTool(name), title: name, detail, note: null, at };
}

function classifyTool(name: string): TaskStepKind {
  const lower = name.toLowerCase();
  if (/(read|grep|glob|find|list|view|search)/.test(lower)) {
    return "read";
  }
  if (/(edit|write|patch|replace|create|apply_patch)/.test(lower)) {
    return "edited";
  }
  if (/(bash|shell|exec|command|terminal|run)/.test(lower)) {
    return "ran";
  }
  return "tool";
}

function summarizeInput(input: RawRecord | null): string | null {
  if (input === null) {
    return null;
  }
  for (const key of ["command", "cmd", "file_path", "path", "pattern", "query"]) {
    const value = input[key];
    if (typeof value === "string" && value.trim() !== "") {
      return clip(value);
    }
  }
  return null;
}

function clip(text: string, max = MAX_DETAIL): string {
  const oneLine = text.trim().replace(/\s+/g, " ");
  return oneLine.length <= max ? oneLine : `${oneLine.slice(0, max - 1)}…`;
}

function parseJson(line: string): RawRecord | null {
  const trimmed = line.trim();
  if (trimmed === "" || !trimmed.startsWith("{")) {
    return null;
  }
  try {
    return asRecord(JSON.parse(trimmed));
  } catch {
    return null;
  }
}

function asRecord(value: unknown): RawRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as RawRecord)
    : null;
}
