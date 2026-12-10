// @vitest-environment happy-dom
import type { AddConnectionRequest } from "@agnostic/core";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { click, find, render, typeInto } from "../test/render";
import { REPO, stubClient } from "../test/workspace-fixture";
import { AddConnectionDialog } from "./add-connection-dialog";
import { LINEAR } from "./connection-fixture";

const settled = () =>
  act(async () => {
    await Promise.resolve();
  });

function open() {
  const added = vi.fn((_body: AddConnectionRequest) => Promise.resolve({ connection: LINEAR }));
  const view = render(
    <AddConnectionDialog
      open
      onOpenChange={vi.fn()}
      client={stubClient({ addConnection: added })}
      repos={[REPO]}
      onAdded={vi.fn()}
    />,
  );
  return { ...view, added };
}

const field = (selector: string) => find<HTMLInputElement>(document.body, selector);

function button(label: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll("button")].find((b) => b.textContent === label);
  if (found === undefined) {
    throw new Error(`no button "${label}"`);
  }
  return found;
}

function row(noun: string, at: number, key: string, value: string): void {
  click(button(`Add ${noun.toLowerCase()}`));
  typeInto(field(`[aria-label="${noun} ${at} name"]`), key);
  typeInto(field(`[aria-label="${noun} ${at} value"]`), value);
}

function toCommand(): void {
  click(find(document.body, 'input[name="connection-kind"]:not(:checked)'));
  typeInto(field("#connection-command"), "npx");
}

it("sends a remote with a header the way agn connect add does", async () => {
  const { added, unmount } = open();
  typeInto(field("#connection-name"), "linear");
  typeInto(field("#connection-url"), "https://mcp.linear.app/mcp");
  row("Header", 1, "Authorization", "Bearer $TOKEN");
  click(button("Add connection"));
  await settled();
  expect(added).toHaveBeenCalledWith({
    name: "linear",
    url: "https://mcp.linear.app/mcp",
    headers: { Authorization: "Bearer $TOKEN" },
  });
  unmount();
});

it("sends a command with an arg and an env variable, and skips a blank row", async () => {
  const { added, unmount } = open();
  typeInto(field("#connection-name"), "github");
  toCommand();
  const args = find<HTMLTextAreaElement>(document.body, "#connection-args");
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  act(() => {
    setter?.call(args, "server");
    args.dispatchEvent(new Event("input", { bubbles: true }));
  });
  row("Variable", 1, "GITHUB_TOKEN", "$GH");
  click(button("Add variable"));
  click(button("Add connection"));
  await settled();
  expect(added).toHaveBeenCalledWith({
    name: "github",
    command: "npx",
    args: ["server"],
    env: { GITHUB_TOKEN: "$GH" },
  });
  unmount();
});

it("refuses a value with no key, and a key given twice, without a request", async () => {
  const { added, unmount } = open();
  typeInto(field("#connection-name"), "github");
  toCommand();
  row("Variable", 1, "", "$GH");
  click(button("Add connection"));
  expect(document.body.querySelector('[role="alert"]')?.textContent).toBe(
    "Each variable needs a name.",
  );
  typeInto(field('[aria-label="Variable 1 name"]'), "TOKEN");
  row("Variable", 2, "TOKEN", "$OTHER");
  click(button("Add connection"));
  expect(document.body.querySelector('[role="alert"]')?.textContent).toBe("TOKEN is given twice.");
  await settled();
  expect(added).not.toHaveBeenCalled();
  unmount();
});

it("sends no repos for Only these with nothing checked, and the id once one is", async () => {
  const { added, unmount } = open();
  typeInto(field("#connection-name"), "linear");
  typeInto(field("#connection-url"), "https://mcp.linear.app/mcp");
  click(button("Add connection"));
  await settled();
  expect(added.mock.calls[0]?.[0]).not.toHaveProperty("repos");
  click(find(document.body, 'input[type="checkbox"]'));
  click(button("Add connection"));
  await settled();
  expect(added.mock.calls[1]?.[0]).toMatchObject({ repos: ["r1"] });
  unmount();
});
