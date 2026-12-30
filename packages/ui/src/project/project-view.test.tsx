// @vitest-environment happy-dom

import type { BotRow } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { taskRow } from "../changes/changes-fixture";
import { click, render } from "../test/render";
import { REPO, stubClient } from "../test/workspace-fixture";
import { ProjectView } from "./project-view";

const NOW = Date.parse("2026-12-30T12:00:00.000Z");

const DEDICATED_BOT = {
  name: "petal-reviewer",
  file: "/mem/bots/petal-reviewer.md",
  profile: "recommended",
  connections: [],
  limits: {
    repos: [REPO.id],
    maxRunning: 1,
    permissionMode: "default",
    allowIgnoreBudget: false,
    allowSkipTests: false,
    allowPush: false,
    allowPr: false,
  },
  instructions: "Review PRs in petal.",
  problem: null,
  unknownConnections: [],
  openRuns: 0,
} as BotRow;

const GLOBAL_BOT = {
  ...DEDICATED_BOT,
  name: "daily-brief",
  limits: { ...DEDICATED_BOT.limits, repos: "all" as const },
  instructions: "Write morning brief.",
} as BotRow;

describe("ProjectView", () => {
  it("shows Threads, splits dedicated vs global Bots, and offers 1-click Board creation", async () => {
    const writes: { path: string; modifiedAt: string | null }[] = [];
    const client = stubClient({
      memoryFile: () =>
        Promise.reject(new DaemonApiError("not found", { code: "not-found", status: 404 })),
      writeMemoryFile: (body) => {
        writes.push({ path: body.path, modifiedAt: body.modifiedAt });
        return Promise.resolve({
          file: {
            path: body.path,
            folder: "projects",
            size: body.text.length,
            modifiedAt: "2026-12-30T12:00:00.000Z",
          },
        });
      },
    });
    const task = taskRow({ id: "t1", repoId: REPO.id, title: "Polish liquid glass" });
    const onOpenTask = vi.fn();

    const { container, unmount } = render(
      <ProjectView
        repo={REPO}
        tasks={[task]}
        bots={[DEDICATED_BOT, GLOBAL_BOT]}
        now={NOW}
        client={client}
        onOpenTask={onOpenTask}
        onOpenBot={vi.fn()}
        onNewBot={vi.fn()}
        onNewTask={vi.fn()}
        onSettings={vi.fn()}
      />,
    );

    expect(container.textContent).toContain("Polish liquid glass");

    const botsTab = Array.from(container.querySelectorAll('[role="tab"]')).find((t) =>
      t.textContent?.includes("Bots"),
    ) as HTMLButtonElement;
    click(botsTab);
    expect(container.textContent).toContain("Dedicated to petal");
    expect(container.textContent).toContain("petal-reviewer");
    expect(container.textContent).toContain("Also active here (All projects)");
    expect(container.textContent).toContain("daily-brief");

    const boardTab = Array.from(container.querySelectorAll('[role="tab"]')).find((t) =>
      t.textContent?.includes("Board"),
    ) as HTMLButtonElement;
    click(boardTab);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toContain("No board for petal yet");

    const createBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Create board for petal"),
    ) as HTMLButtonElement;
    await act(async () => {
      createBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(writes).toEqual([{ path: "projects/petal/board.md", modifiedAt: null }]);
    unmount();
  });
});
