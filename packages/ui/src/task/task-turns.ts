import type { TaskStep } from "@agnostic/core";

export type TurnSegment =
  | { kind: "steps"; id: string; steps: TaskStep[] }
  | { kind: "assistant"; step: TaskStep };

export type ConversationTurn = {
  id: string;
  user: string | null;
  segments: TurnSegment[];
};

/**
 * Groups transcript steps into chronological ADE conversation turns while preserving exact
 * interleaving between agent commentary and tool/thought step groups inside each turn.
 */
export function buildConversationTurns(
  initialPrompt: string,
  steps: TaskStep[],
  fallbackResult: string | null,
): ConversationTurn[] {
  const turns: ConversationTurn[] = [
    { id: "turn-0", user: initialPrompt.trim() || null, segments: [] },
  ];
  let current = turns[0] as ConversationTurn;

  for (const step of steps) {
    if (step.kind === "user") {
      const text = cleanUserText(step.detail ?? step.title);
      if (text === "" || isPromptBoilerplate(text)) {
        continue;
      }
      if (turns.length === 1 && current.segments.length === 0 && text === initialPrompt.trim()) {
        continue;
      }
      current = { id: `turn-${turns.length}`, user: text, segments: [] };
      turns.push(current);
      continue;
    }
    if (step.kind === "assistant") {
      current.segments.push({ kind: "assistant", step });
      continue;
    }
    const last = current.segments.at(-1);
    if (last !== undefined && last.kind === "steps") {
      last.steps.push(step);
    } else {
      current.segments.push({
        kind: "steps",
        id: `${current.id}-steps-${current.segments.length}`,
        steps: [step],
      });
    }
  }

  const hasAssistant = turns.some((t) => t.segments.some((s) => s.kind === "assistant"));
  if (!hasAssistant && fallbackResult !== null && fallbackResult.trim() !== "") {
    current.segments.push({
      kind: "assistant",
      step: {
        id: "fallback-result",
        kind: "assistant",
        title: "Summary",
        detail: fallbackResult,
        note: null,
        at: "",
      },
    });
  }
  return turns;
}

function cleanUserText(raw: string): string {
  return raw
    .trim()
    .replace(/^## Reply\s*\n+/i, "")
    .trim();
}

function isPromptBoilerplate(text: string): boolean {
  if (/^# Task [a-z0-9]+:/i.test(text) && text.includes("## Spec")) {
    return true;
  }
  return (
    /^<(?:environment_context|permissions|collaboration_mode|INSTRUCTIONS|user_instructions)\b/i.test(
      text,
    ) || text.startsWith("# AGENTS.md instructions for ")
  );
}
