// @vitest-environment happy-dom
import type { AddConnectionRequest, ConnectionResponse } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { click, find, render, typeInto } from "../test/render";
import { REPO, stubClient } from "../test/workspace-fixture";
import { AddConnectionDialog } from "./add-connection-dialog";
import { LINEAR } from "./connection-fixture";

async function settled(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

function open(addConnection: (body: AddConnectionRequest) => Promise<ConnectionResponse>) {
  const onAdded = vi.fn();
  const onOpenChange = vi.fn();
  const view = render(
    <AddConnectionDialog
      open
      onOpenChange={onOpenChange}
      client={stubClient({ addConnection: vi.fn(addConnection) })}
      repos={[REPO]}
      onAdded={onAdded}
    />,
  );
  return { ...view, onAdded, onOpenChange };
}

function field(selector: string): HTMLInputElement {
  return find<HTMLInputElement>(document.body, selector);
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

function fillRemote(): void {
  typeInto(field("#connection-name"), "linear");
  typeInto(field("#connection-url"), "https://mcp.linear.app/mcp");
  click(button("Add header"));
  typeInto(field('[aria-label="Header 1 name"]'), "Authorization");
  typeInto(field('[aria-label="Header 1 value"]'), "$LINEAR");
}

it("posts the form once, then closes and hands the row up", async () => {
  const added = vi.fn(() => Promise.resolve({ connection: LINEAR }));
  const { onAdded, onOpenChange, unmount } = open(added);
  fillRemote();
  click(button("Add connection"));
  await settled();
  expect(added).toHaveBeenCalledTimes(1);
  expect(added).toHaveBeenCalledWith({
    name: "linear",
    url: "https://mcp.linear.app/mcp",
    headers: { Authorization: "$LINEAR" },
  });
  expect(onAdded).toHaveBeenCalledWith(LINEAR);
  expect(onOpenChange).toHaveBeenCalledWith(false);
  unmount();
});

it("sends a command's args and picked repos", async () => {
  const added = vi.fn(() => Promise.resolve({ connection: LINEAR }));
  const { unmount } = open(added);
  typeInto(field("#connection-name"), "files");
  click(find(document.body, 'input[name="connection-kind"]:not(:checked)'));
  typeInto(field("#connection-command"), "npx");
  const args = find<HTMLTextAreaElement>(document.body, "#connection-args");
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  act(() => {
    setter?.call(args, "-y\nserver");
    args.dispatchEvent(new Event("input", { bubbles: true }));
  });
  click(find(document.body, 'input[type="checkbox"]'));
  click(button("Add connection"));
  await settled();
  expect(added).toHaveBeenCalledWith({
    name: "files",
    command: "npx",
    args: ["-y", "server"],
    repos: ["r1"],
  });
  unmount();
});

it("draws a literal-secret refusal's message and hint under the fields and stays open", async () => {
  const refused = vi.fn(() =>
    Promise.reject(
      new DaemonApiError("header Authorization of linear looks like a secret", {
        code: "connection-literal-secret",
        status: 400,
        hint: "write the whole value as $NAME and put the rest in the variable",
      }),
    ),
  );
  const { onOpenChange, unmount } = open(refused);
  fillRemote();
  click(button("Add connection"));
  await settled();
  const text = document.body.textContent ?? "";
  expect(text).toContain("header Authorization of linear looks like a secret");
  expect(text).toContain("write the whole value as $NAME");
  expect(onOpenChange).not.toHaveBeenCalled();
  unmount();
});

it("names a problem it can see and sends nothing", async () => {
  const added = vi.fn(() => Promise.resolve({ connection: LINEAR }));
  const { unmount } = open(added);
  click(button("Add connection"));
  expect(document.body.textContent).toContain("Give the connection a name.");
  typeInto(field("#connection-name"), "linear");
  click(button("Add connection"));
  expect(document.body.textContent).toContain("A remote connection needs a URL.");
  await settled();
  expect(added).not.toHaveBeenCalled();
  unmount();
});

it("clears a typed value when it closes and keeps value fields out of autofill", () => {
  const client = stubClient({});
  const dialog = (isOpen: boolean) => (
    <AddConnectionDialog
      open={isOpen}
      onOpenChange={vi.fn()}
      client={client}
      repos={[REPO]}
      onAdded={vi.fn()}
    />
  );
  const view = render(dialog(true));
  fillRemote();
  const value = field('[aria-label="Header 1 value"]');
  expect(value.getAttribute("autocomplete")).toBe("off");
  expect(value.getAttribute("spellcheck")).toBe("false");
  view.update(dialog(false));
  view.update(dialog(true));
  expect(field("#connection-name").value).toBe("");
  expect(document.body.querySelector('[aria-label="Header 1 value"]')).toBeNull();
  view.unmount();
});
