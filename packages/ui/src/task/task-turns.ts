import type { TaskStep } from "@agnostic/core";

export type ConversationTurn = {
  id: string;
  user: string | null;
  steps: TaskStep[];
  responses: TaskStep[];
};

/**
 * Groups a flat chronological list of transcript steps into ADE conversation turns:
 * Turn 1 opens with the task's original prompt, collects its work steps and agent replies,
 * and every subsequent real user message starts a new turn.
 */
export function buildConversationTurns(
  initialPrompt: string,
  steps: TaskStep[],
  fallbackResult: string | null,
): ConversationTurn[] {
  const turns: ConversationTurn[] = [
    { id: "turn-0", user: initialPrompt.trim() || null, steps: [], responses: [] },
  ];
  let current = turns[0] as ConversationTurn;

  for (const step of steps) {
    if (step.kind === "user") {
      const text = (step.detail ?? step.title).trim();
      if (text === "" || isPromptBoilerplate(text)) {
        continue;
      }
      // If the very first user message repeats the initial prompt verbatim, attach work to turn-0.
      if (
        turns.length === 1 &&
        current.steps.length === 0 &&
        current.responses.length === 0 &&
        text === initialPrompt.trim()
      ) {
        continue;
      }
      current = { id: `turn-${turns.length}`, user: text, steps: [], responses: [] };
      turns.push(current);
      continue;
    }
    if (step.kind === "assistant") {
      current.responses.push(step);
      continue;
    }
    current.steps.push(step);
  }

  const hasAssistant = turns.some((t) => t.responses.length > 0);
  if (!hasAssistant && fallbackResult !== null && fallbackResult.trim() !== "") {
    current.responses.push({
      id: "fallback-result",
      kind: "assistant",
      title: "Summary",
      detail: fallbackResult,
      note: null,
      at: "",
    });
  }
  return turns;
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
