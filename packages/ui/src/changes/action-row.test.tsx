// @vitest-environment happy-dom

import type { AskCommitResponse, ChangesResponse, TaskListRow } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../components/tooltip";
import { click, render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { ActionRow } from "./action-row";
import { changesResponse, FILES, taskRow } from "./changes-fixture";
import { ChangesPanel } from "./changes-panel";

const LABEL = "Ask the agent to commit";

function panelClient(read: Partial<ChangesResponse>): DaemonClient {
  return stubClient({
    taskChanges: () => Promise.resolve(changesResponse(read)),
    taskDiff: () => Promise.resolve({ patch: "" }),
    editors: () => Promise.resolve({ editors: [], default: null }),
  });
}

function response(): AskCommitResponse {
  return { task: taskRow(), via: "live", prompt: "Commit your work on `agn/invite-links-a1b2`." };
}

async function panel(opts: {
  read: Partial<ChangesResponse>;
  task?: TaskListRow;
  onAskCommit?: () => Promise<AskCommitResponse | null>;
}) {
  const view = render(
    <TooltipProvider delayDuration={0}>
      <ChangesPanel
        task={opts.task ?? taskRow()}
        client={panelClient(opts.read)}
        notice={null}
        onOpen={() => Promise.resolve()}
        onCreatePr={() => Promise.resolve(null)}
        onUpdate={() => Promise.resolve(null)}
        onAskCommit={opts.onAskCommit ?? (() => Promise.resolve(null))}
        onClose={vi.fn()}
        onLoaded={() => undefined}
      />
    </TooltipProvider>,
  );
  await act(async () => undefined);
  await act(async () => undefined);
  return view;
}

function button(container: HTMLElement, label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll("button")).find(
    (one) => one.textContent === label,
  );
  if (found === undefined) {
    throw new Error(`no ${label} button`);
  }
  return found;
}

/** Opens a Radix tooltip: a real hover needs the pointer events its trigger listens for. */
async function hover(element: Element): Promise<void> {
  await act(async () => {
    element.dispatchEvent(
      new PointerEvent("pointerenter", { bubbles: true, pointerType: "mouse" }),
    );
    element.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

describe("Ask the agent to commit", () => {
  it("is enabled with the tooltip naming the branch and the repo's file", async () => {
    const { container, unmount } = await panel({ read: {} });
    const control = button(container, LABEL);
    expect(control.disabled).toBe(false);
    await hover(control.parentElement ?? control);
    expect(document.body.textContent).toContain(
      "Sends the agent a prompt to commit its work on `agn/invite-links-a1b2`",
    );
    expect(document.body.textContent).toContain(".ag/prompts/commit.md");
    expect(document.body.textContent).toContain("agn runs no git command itself");
    unmount();
  });

  it("is disabled with its own text when there is nothing uncommitted", async () => {
    const committed = FILES.map((file) => ({ ...file, state: "committed" as const }));
    const { container, unmount } = await panel({ read: { files: committed, uncommitted: 0 } });
    const control = button(container, LABEL);
    expect(control.disabled).toBe(true);
    await hover(control.parentElement ?? control);
    expect(document.body.textContent).toContain(
      "Nothing to commit: the working tree is clean. The files listed are the branch's commits against main.",
    );
    unmount();
  });

  it("names no file list in that text when the branch has nothing on it", async () => {
    const { container, unmount } = await panel({ read: { files: [], uncommitted: 0 } });
    const control = button(container, LABEL);
    expect(control.disabled).toBe(true);
    await hover(control.parentElement ?? control);
    expect(document.body.textContent).toContain("Nothing to commit: the working tree is clean.");
    expect(document.body.textContent).not.toContain("The files listed");
    unmount();
  });

  it("is disabled with the Resume-first text once the worktree was cleaned", async () => {
    const cleaned = taskRow({ status: "stopped", worktreePresent: false });
    const { container, unmount } = await panel({ read: {}, task: cleaned });
    const control = button(container, LABEL);
    expect(control.disabled).toBe(true);
    await hover(control.parentElement ?? control);
    expect(document.body.textContent).toContain("Resume first: the worktree was cleaned");
    unmount();
  });

  it("asks once per click, holds the row while it waits, and draws what came back", async () => {
    let settle: (response: AskCommitResponse) => void = () => undefined;
    const onAskCommit = vi.fn(
      () =>
        new Promise<AskCommitResponse | null>((resolve) => {
          settle = resolve;
        }),
    );
    const { container, unmount } = await panel({ read: {}, onAskCommit });
    await act(async () => {
      click(button(container, LABEL));
      await Promise.resolve();
    });
    expect(onAskCommit).toHaveBeenCalledTimes(1);
    expect(button(container, LABEL).disabled).toBe(true);
    expect(button(container, "Bring up to date").disabled).toBe(true);

    await act(async () => {
      settle(response());
      await Promise.resolve();
    });
    expect(container.textContent).toContain("Asked the agent to commit in its session.");
    unmount();
  });
});

function actionRow(behind: number, over: Partial<ChangesResponse> = {}) {
  return render(
    <TooltipProvider delayDuration={0}>
      <ActionRow
        task={taskRow()}
        changes={changesResponse({ behind, ...over })}
        notice={null}
        editors={null}
        busy={null}
        cleaned={false}
        onOpen={() => undefined}
        onCreatePr={() => Promise.resolve(null)}
        onAskCommit={() => undefined}
        onUpdate={() => undefined}
      />
    </TooltipProvider>,
  );
}

describe("Bring up to date's warning tone", () => {
  it("colours the icon only once the branch has fallen behind", () => {
    const behind = actionRow(4);
    const icon = button(behind.container, "Bring up to date").querySelector("svg");
    expect(icon?.getAttribute("style")).toContain("--warning");
    behind.unmount();

    const upToDate = actionRow(0);
    const plainIcon = button(upToDate.container, "Bring up to date").querySelector("svg");
    expect(plainIcon?.getAttribute("style")).toBeFalsy();
    upToDate.unmount();
  });
});

describe("a merged branch", () => {
  it("disables Create PR and Bring up to date with the reason, even with a remote and a leftover edit", async () => {
    const leftover = FILES.slice(0, 1);
    const { container, unmount } = actionRow(0, { merged: true, uncommitted: 1, files: leftover });
    const pr = button(container, "Create PR");
    const update = button(container, "Bring up to date");
    expect(pr.disabled).toBe(true);
    expect(update.disabled).toBe(true);
    await hover(pr.parentElement ?? pr);
    expect(document.body.textContent).toContain(
      "Merged into main: nothing left to open a pull request for.",
    );
    await hover(update.parentElement ?? update);
    expect(document.body.textContent).toContain("Merged into main: nothing to bring up to date.");
    expect(button(container, LABEL).disabled).toBe(false);
    unmount();
  });

  it("reads Merged into the base in the panel body, with no list and nothing to commit", async () => {
    const read = { merged: true, ahead: 0, uncommitted: 0, files: [] };
    const { container, unmount } = await panel({ read });
    expect(container.textContent).toContain("Merged into main.");
    expect(container.textContent).not.toContain("No changes against");
    expect(container.querySelector('[role="option"]')).toBeNull();
    expect(button(container, LABEL).disabled).toBe(true);
    unmount();
  });
});
