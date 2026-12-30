// @vitest-environment happy-dom

import type { BudgetReport, Profile, RecommendRequest, Task } from "@agnostic/core";
import { DaemonApiError, type DaemonClient } from "@agnostic/core/browser";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TaskNotice } from "../store/task-notices";
import { click, render } from "../test/render";
import { KEYED_PROFILE, PROFILE, stubClient } from "../test/workspace-fixture";
import { HandoffDialog } from "./handoff-dialog";

const OVER_BUDGET: BudgetReport = {
  day: { limitUsd: 5, spentUsd: 5.2, state: "exceeded" },
  week: null,
};

const TASK: Task = {
  id: "task1",
  repoId: "r1",
  title: "Port the parser",
  prompt: "port the parser",
  profileId: PROFILE.id,
  worktreePath: "/tmp/wt/task1",
  branch: "agn/port-the-parser",
  status: "running",
  origin: "agn",
  baseCommit: null,
  compareId: null,
  bot: null,
  startedBy: null,
  createdAt: "2026-09-14T09:00:00.000Z",
  updatedAt: "2026-09-14T10:00:00.000Z",
};

const REFUSED: TaskNotice = {
  action: "handoff",
  host: "dialog",
  error: new DaemonApiError("codex is not installed", {
    code: "profile-unavailable",
    hint: "Run `agn doctor`.",
    status: 409,
  }),
  at: 1000,
};

function button(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll("button")).find(
    (one) => one.textContent === label,
  );
  if (found === undefined) {
    throw new Error(`no "${label}" button`);
  }
  return found;
}

function open(
  notice: TaskNotice | null,
  onSubmit: () => Promise<boolean>,
  opts: {
    profiles?: Profile[];
    budget?: BudgetReport | null;
    pick?: string;
    client?: DaemonClient;
  } = {},
) {
  const profiles = opts.profiles ?? [PROFILE];
  const pick = opts.pick ?? PROFILE.id;
  const rendered = render(
    <HandoffDialog
      task={TASK}
      profiles={profiles}
      budget={opts.budget ?? null}
      notice={notice}
      client={opts.client ?? stubClient()}
      onSubmit={onSubmit}
    />,
  );
  act(() => button("Hand off").click());
  const trigger = document.getElementById("handoff-profile") as HTMLButtonElement;
  act(() => trigger.click());
  // The option draws the chip, not the id: "claude-code · opus", with the billing badge after it.
  const item = Array.from(document.querySelectorAll('[role="option"]')).find(
    (one) => one.getAttribute("title") === pick || one.querySelector(`[title="${pick}"]`) !== null,
  ) as HTMLElement | undefined;
  act(() => item?.click());
  return rendered;
}

const CODEX: Profile = {
  ...PROFILE,
  id: "codex:gpt-5.6:native",
  harness: "codex",
  model: "gpt-5.6",
};

function recommending(asked: RecommendRequest[]): DaemonClient {
  return stubClient({
    recommend: (body) => {
      asked.push(body);
      return Promise.resolve({
        recommendation: {
          recommended: {
            profileId: CODEX.id,
            reason: "ahead on the shell benchmarks",
            evidence: "some",
            sources: [],
          },
          alternative: null,
          worthTrying: null,
          riskNote: null,
          taskClass: {
            intent: "debug",
            scope: "small",
            risk: [],
            needsBrowser: false,
            automaticIntent: null,
          },
        },
      });
    },
  });
}

afterEach(() => vi.useRealTimers());

describe("HandoffDialog", () => {
  it("asks agn who should take the task next, for the prompt the task already has", async () => {
    vi.useFakeTimers();
    const asked: RecommendRequest[] = [];
    const { unmount } = render(
      <HandoffDialog
        task={TASK}
        profiles={[PROFILE, CODEX]}
        budget={null}
        notice={null}
        client={recommending(asked)}
        onSubmit={() => Promise.resolve(true)}
        open
      />,
    );
    await act(async () => {
      vi.advanceTimersByTime(400);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(asked).toEqual([{ repoId: TASK.repoId, prompt: TASK.prompt, dryRun: true }]);
    expect(document.body.textContent).toContain("ahead on the shell benchmarks");
    expect(document.body.textContent).toContain("Evidence: some");
    // The select follows the pick, so the button already names who would take it.
    expect(button("Hand off to codex")).toBeDefined();
    unmount();
  });

  it("stays open with the daemon's answer in it when the handoff is refused", async () => {
    const { unmount } = open(REFUSED, () => Promise.resolve(false));
    await act(async () => button("Hand off to claude-code").click());

    expect(document.body.textContent).toContain("Port the parser");
    expect(document.body.textContent).toContain(
      "Hand off failed for Port the parser: codex is not installed",
    );
    expect(document.body.textContent).toContain("Run agn doctor.");
    expect(button("Hand off to claude-code").disabled).toBe(false);
    unmount();
  });

  it("closes once the child has started", async () => {
    const onSubmit = vi.fn(() => Promise.resolve(true));
    const { unmount } = open(null, onSubmit);
    await act(async () => button("Hand off to claude-code").click());

    expect(onSubmit).toHaveBeenCalledWith({ profile: PROFILE.id });
    expect(document.body.textContent).not.toContain("Note for the next agent");
    unmount();
  });

  it("carries the note's ignore checkbox into the posted body for an over-budget profile", async () => {
    const onSubmit = vi.fn(() => Promise.resolve(true));
    const { unmount } = open(null, onSubmit, {
      profiles: [KEYED_PROFILE],
      budget: OVER_BUDGET,
      pick: KEYED_PROFILE.id,
    });

    expect(document.body.textContent).toContain("Over budget: today $5.20 of $5.00.");
    const box = document.querySelector('input[type="checkbox"]') as HTMLInputElement;
    click(box);
    await act(async () => button("Hand off to claude-code").click());

    expect(onSubmit).toHaveBeenCalledWith({ profile: KEYED_PROFILE.id, ignoreBudget: true });
    unmount();
  });

  it("stays closed with no click, as every caller but the palette leaves it", () => {
    const { unmount } = render(
      <HandoffDialog
        task={TASK}
        profiles={[PROFILE]}
        budget={null}
        notice={null}
        client={stubClient()}
        onSubmit={() => Promise.resolve(true)}
      />,
    );

    expect(document.body.textContent).not.toContain("Note for the next agent");
    unmount();
  });

  it("opens under the palette's control, with no click on its own trigger, and reports Cancel back", () => {
    const onOpenChange = vi.fn();
    const { unmount } = render(
      <HandoffDialog
        task={TASK}
        profiles={[PROFILE]}
        budget={null}
        notice={null}
        client={stubClient()}
        onSubmit={() => Promise.resolve(true)}
        open
        onOpenChange={onOpenChange}
      />,
    );

    expect(document.body.textContent).toContain("Note for the next agent");
    act(() => button("Cancel").click());

    expect(onOpenChange).toHaveBeenCalledWith(false);
    unmount();
  });
});
