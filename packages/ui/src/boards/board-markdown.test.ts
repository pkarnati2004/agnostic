import { describe, expect, it } from "vitest";
import {
  defaultBoardMarkdown,
  isBoardPath,
  parseBoardMarkdown,
  serializeBoardMarkdown,
} from "./board-markdown";

describe("board-markdown", () => {
  it("detects board paths", () => {
    expect(isBoardPath("projects/petal/board.md")).toBe(true);
    expect(isBoardPath("boards/sprint.md")).toBe(true);
    expect(isBoardPath("board.md")).toBe(true);
    expect(isBoardPath("projects/petal/context.md")).toBe(false);
  });

  it("round-trips cards with task, bot, pr metadata and notes", () => {
    const source = [
      "# Petal Board",
      "",
      "## Backlog",
      "- [ ] Add retry metrics <!-- task:t1 bot:daily-brief pr:#42 -->",
      "  Track p95 latency",
      "",
      "## Done",
      "- [x] Ship Liquid Glass",
      "",
    ].join("\n");

    const parsed = parseBoardMarkdown(source);
    expect(parsed.title).toBe("Petal Board");
    expect(parsed.columns).toHaveLength(2);
    expect(parsed.columns[0]?.cards[0]).toMatchObject({
      title: "Add retry metrics",
      done: false,
      note: "Track p95 latency",
      taskId: "t1",
      botName: "daily-brief",
      pr: "#42",
    });
    expect(parsed.columns[1]?.cards[0]?.done).toBe(true);

    const out = serializeBoardMarkdown(parsed);
    expect(out).toBe(source);
  });

  it("produces four default lanes for starter boards", () => {
    const parsed = parseBoardMarkdown(defaultBoardMarkdown("petal"));
    expect(parsed.columns.map((c) => c.title)).toEqual([
      "Backlog",
      "In Progress",
      "Needs You",
      "Done",
    ]);
  });
});
