import type { McpTool } from "./tool.js";
import { readTools } from "./tools-read.js";
import { writeTools } from "./tools-write.js";

// Read first: an agent scanning the list meets the tools that cannot cost anything before the four
// that start and stop work (ADR 036 Q11 settled the first nine; agn_queue joined the read ones).
export const tools: McpTool<unknown>[] = [...readTools, ...writeTools];

/** `among` is the list a server was given, which may hold fewer than all nine. */
export function findTool(name: string, among: McpTool<unknown>[] = tools): McpTool<unknown> | null {
  return among.find((tool) => tool.name === name) ?? null;
}
