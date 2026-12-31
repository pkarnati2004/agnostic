import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type { TaskStep, TaskStepKind } from "@agnostic/core";

export { findTranscriptFile } from "./transcript-find.js";

const MAX_STEPS = 240;
const MAX_DETAIL = 320;
const MAX_MESSAGE = 4000;
const MAX_FILE_BYTES = 16 * 1024 * 1024;

type RawRecord = Record<string, unknown>;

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
    pushThought(out, id, block.thinking, at);
  } else if (block.type === "tool_use" && typeof block.name === "string") {
    pushTool(out, id, block.name, summarizeInput(asRecord(block.input)), at);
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
  if (payload.type === "agent_reasoning" && typeof payload.text === "string") {
    pushThought(out, id, payload.text, at);
    return;
  }
  if (payload.type === "function_call" && typeof payload.name === "string") {
    const argText = typeof payload.arguments === "string" ? payload.arguments : "";
    pushTool(out, id, payload.name, summarizeInput(parseJson(argText)) ?? clip(argText), at);
    return;
  }
  if (payload.type === "custom_tool_call" && typeof payload.name === "string") {
    const inputText = typeof payload.input === "string" ? payload.input : "";
    pushTool(out, id, payload.name, clip(inputText), at);
    return;
  }
  if (payload.type === "local_shell_call") {
    const action = asRecord(payload.action);
    pushTool(out, id, "shell", formatCommandValue(action?.command), at);
    return;
  }
  if (payload.type === "exec_command_begin") {
    pushTool(out, id, "shell", formatCommandValue(payload.command), at);
    return;
  }
  if (payload.type === "reasoning" && Array.isArray(payload.summary)) {
    for (let j = 0; j < payload.summary.length; j += 1) {
      const part = asRecord(payload.summary[j]);
      if (part !== null && typeof part.text === "string") {
        pushThought(out, `${id}:${j}`, part.text, at);
      }
    }
    return;
  }
  if (payload.type === "message" && Array.isArray(payload.content)) {
    if (payload.role !== "user" && payload.role !== "assistant") {
      return;
    }
    for (let j = 0; j < payload.content.length; j += 1) {
      const part = asRecord(payload.content[j]);
      if (part !== null && typeof part.text === "string") {
        pushText(out, `${id}:${j}`, payload.role, part.text, at);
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
  let clean = rawText.trim();
  if (kind === "user") {
    clean = clean.replace(/^## Reply\s*\n+/i, "").trim();
  }
  if (clean === "" || (kind === "user" && isInjectedPrompt(clean))) {
    return;
  }
  const clipped = clean.slice(0, MAX_MESSAGE);
  const prev = out.at(-1);
  if (prev !== undefined && prev.kind === kind && prev.detail === clipped) {
    return;
  }
  const firstLine = clean.split("\n")[0] ?? clean;
  out.push({ id, kind, title: clip(firstLine, 120), detail: clipped, note: null, at });
}

function pushThought(out: TaskStep[], id: string, raw: string, at: string): void {
  const snippet = clip(raw);
  if (snippet === "") {
    return;
  }
  const prev = out.at(-1);
  if (prev !== undefined && prev.kind === "thought" && prev.detail === snippet) {
    return;
  }
  out.push({ id, kind: "thought", title: "Thought", detail: snippet, note: null, at });
}

function pushTool(
  out: TaskStep[],
  id: string,
  name: string,
  detail: string | null,
  at: string,
): void {
  const kind = classifyTool(name);
  const prev = out.at(-1);
  if (prev !== undefined && prev.kind === kind && prev.detail === detail) {
    return;
  }
  out.push({ id, kind, title: toolLabel(kind, name), detail, note: null, at });
}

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

function toolLabel(kind: TaskStepKind, name: string): string {
  switch (kind) {
    case "read":
      return "Read";
    case "edited":
      return "Edited";
    case "ran":
      return "Ran";
    default:
      return name;
  }
}

function summarizeInput(input: RawRecord | null): string | null {
  if (input === null) {
    return null;
  }
  for (const key of ["command", "cmd", "file_path", "path", "pattern", "query"]) {
    const formatted = formatCommandValue(input[key]);
    if (formatted !== null) {
      return formatted;
    }
  }
  return null;
}

function formatCommandValue(value: unknown): string | null {
  if (typeof value === "string" && value.trim() !== "") {
    return clip(value);
  }
  if (Array.isArray(value)) {
    const parts = value.filter((item): item is string => typeof item === "string");
    if (parts.length === 0) {
      return null;
    }
    const stripped =
      parts.length >= 3 &&
      /^(?:\/bin\/)?(?:bash|zsh|sh)$/.test(parts[0] ?? "") &&
      /^-l?c$/.test(parts[1] ?? "")
        ? parts.slice(2).join(" ")
        : parts.join(" ");
    return stripped.trim() === "" ? null : clip(stripped);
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
