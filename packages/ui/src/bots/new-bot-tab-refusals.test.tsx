// @vitest-environment happy-dom
import type { AddBotRequest } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { bot, LINEAR } from "../settings/connection-fixture";
import { click, find, render } from "../test/render";
import { button, PROFILE, REPO, setValue, stubClient } from "../test/workspace-fixture";
import { NewBotTab } from "./new-bot-tab";

function draw(addBot: (body: AddBotRequest) => Promise<{ bot: ReturnType<typeof bot> }>) {
  const onCreated = vi.fn();
  const rendered = render(
    <NewBotTab
      client={stubClient({ addBot })}
      active
      profiles={[PROFILE]}
      repos={[REPO]}
      connections={[LINEAR]}
      onCreated={onCreated}
    />,
  );
  return { ...rendered, onCreated };
}

function fill(container: HTMLElement, name: string) {
  act(() => setValue(find(container, "#new-bot-name"), name));
  act(() => setValue(find(container, "textarea"), "Sort the new issues."));
}

it("stays on the tab with the fields kept when the name is taken", async () => {
  const taken = new DaemonApiError("bot triage already exists", {
    code: "bot-exists",
    status: 409,
    hint: "Pick another name.",
  });
  const { container, onCreated, unmount } = draw(() => Promise.reject(taken));
  fill(container, "triage");
  await act(async () => click(button("Create")));
  expect(container.textContent).toContain("bot triage already exists");
  expect(container.textContent).toContain("Pick another name.");
  expect(find<HTMLInputElement>(container, "#new-bot-name").value).toBe("triage");
  expect(find<HTMLTextAreaElement>(container, "textarea").value).toBe("Sort the new issues.");
  expect(button("Create").disabled).toBe(false);
  expect(onCreated).not.toHaveBeenCalled();
  unmount();
});

it("sends the trimmed name", async () => {
  const addBot = vi.fn((_body: AddBotRequest) => Promise.resolve({ bot: bot("triage", []) }));
  const { container, unmount } = draw(addBot);
  fill(container, "  triage ");
  await act(async () => click(button("Create")));
  expect(addBot.mock.calls[0]?.[0].name).toBe("triage");
  unmount();
});

it("sends a name with a space or slash to the daemon, and draws its refusal", async () => {
  const refusal = new DaemonApiError("bot name must use letters, digits, - and _", {
    code: "request-invalid",
    status: 400,
  });
  const addBot = vi.fn((_body: AddBotRequest) => Promise.reject(refusal));
  const { container, onCreated, unmount } = draw(addBot);
  fill(container, "a/b c");
  await act(async () => click(button("Create")));
  expect(container.textContent).toContain("bot name must use letters");
  expect(onCreated).not.toHaveBeenCalled();
  unmount();
});

it("refuses a Max running that is not a number before any request", () => {
  const addBot = vi.fn();
  const { container, unmount } = draw(addBot);
  fill(container, "triage");
  act(() => setValue(find(container, "#new-bot-max-running"), "x"));
  expect(button("Create").disabled).toBe(true);
  expect(container.textContent).toContain("Max running must be a whole number");
  expect(addBot).not.toHaveBeenCalled();
  unmount();
});
