// @vitest-environment happy-dom
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { click, render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { LINEAR } from "./connection-fixture";
import { RemoveConnectionDialog } from "./remove-connection-dialog";

async function settled(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

function open(removeConnection: () => Promise<{ connection: typeof LINEAR }>) {
  const remove = vi.fn(removeConnection);
  const onRemoved = vi.fn();
  const onOpenChange = vi.fn();
  const view = render(
    <RemoveConnectionDialog
      row={LINEAR}
      file="/Users/you/.agnostic/mcp.yaml"
      client={stubClient({ removeConnection: remove })}
      onOpenChange={onOpenChange}
      onRemoved={onRemoved}
    />,
  );
  return { ...view, remove, onRemoved, onOpenChange };
}

function button(label: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll("button")].find(
    (one) => one.textContent === label,
  );
  if (found === undefined) {
    throw new Error(`no button "${label}"`);
  }
  return found;
}

it("names the file and says no secret is deleted", () => {
  const { unmount } = open(() => Promise.resolve({ connection: LINEAR }));
  const text = document.body.textContent ?? "";
  expect(text).toContain("Remove linear?");
  expect(text).toContain("This takes linear out of /Users/you/.agnostic/mcp.yaml.");
  expect(text).toContain("No secret is deleted.");
  unmount();
});

it("removes the connection on confirm, then closes", async () => {
  const { remove, onRemoved, onOpenChange, unmount } = open(() =>
    Promise.resolve({ connection: LINEAR }),
  );
  click(button("Remove connection"));
  await settled();
  expect(remove).toHaveBeenCalledWith("linear");
  expect(onRemoved).toHaveBeenCalledTimes(1);
  expect(onOpenChange).toHaveBeenCalledWith(false);
  unmount();
});

it("sends nothing on Cancel", () => {
  const { remove, onOpenChange, unmount } = open(() => Promise.resolve({ connection: LINEAR }));
  click(button("Cancel"));
  expect(remove).not.toHaveBeenCalled();
  expect(onOpenChange).toHaveBeenCalledWith(false);
  unmount();
});

it("keeps a refusal in the dialog", async () => {
  const { onRemoved, unmount } = open(() =>
    Promise.reject(
      new DaemonApiError("no connection named linear", {
        code: "connection-not-found",
        status: 404,
        hint: "run `agn connect list`",
      }),
    ),
  );
  click(button("Remove connection"));
  await settled();
  expect(document.body.textContent).toContain("no connection named linear");
  expect(document.body.textContent).toContain("agn connect list");
  expect(onRemoved).not.toHaveBeenCalled();
  unmount();
});
