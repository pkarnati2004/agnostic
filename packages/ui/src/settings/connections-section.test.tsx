// @vitest-environment happy-dom
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { TooltipProvider } from "../components/tooltip";
import { click, find, render } from "../test/render";
import { REPO, stubClient } from "../test/workspace-fixture";
import { bot, FILES, LINEAR } from "./connection-fixture";
import { ConnectionsSection } from "./connections-section";

function draw(overrides: Partial<Parameters<typeof ConnectionsSection>[0]> = {}) {
  return render(
    <TooltipProvider>
      <ConnectionsSection
        client={stubClient()}
        rows={[LINEAR, FILES]}
        file="/Users/you/.agnostic/mcp.yaml"
        bots={[bot("daily", ["linear"])]}
        botsError={null}
        repos={[REPO]}
        error={null}
        onChanged={vi.fn()}
        {...overrides}
      />
    </TooltipProvider>,
  );
}

function row(container: HTMLElement, name: string): string {
  return find(container, `[data-connection="${name}"]`).textContent ?? "";
}

it("prints each row's transport, repos, secrets, users and delivery", () => {
  const { container, unmount } = draw();
  const linear = row(container, "linear");
  expect(linear).toContain("remote · https://mcp.linear.app/mcp");
  expect(linear).toContain("all repos");
  expect(linear).toContain("$LINEAR not set");
  expect(linear).toContain("Used bydaily");
  expect(linear).toContain("none yet");
  const files = row(container, "files");
  expect(files).toContain("stdio · npx -y server");
  expect(files).toContain("1 repo");
  expect(files).toContain("Secrets-");
  expect(files).toContain("Used by-");
  unmount();
});

it("names the repos behind a count in a tooltip", () => {
  const { container, unmount } = draw();
  const trigger = find<HTMLButtonElement>(
    find(container, '[data-connection="files"]'),
    "dd button",
  );
  act(() => trigger.focus());
  expect(document.body.textContent).toContain("petal");
  unmount();
});

it("never draws a header or env value", () => {
  const { container, unmount } = draw();
  expect(container.textContent).not.toContain("/srv/literal-root");
  expect(container.innerHTML).not.toContain("/srv/literal-root");
  expect(container.textContent).not.toContain("Authorization");
  unmount();
});

it("says so when there are no connections, and draws a failed read in the daemon's words", () => {
  const empty = draw({ rows: [] });
  expect(empty.container.textContent).toContain("No connections yet.");
  empty.unmount();
  const error = new DaemonApiError("mcp.yaml is not valid", {
    code: "ag-file-invalid",
    status: 400,
    hint: "fix `~/.agnostic/mcp.yaml`",
  });
  const failed = draw({ rows: null, error });
  expect(failed.container.textContent).toContain("mcp.yaml is not valid");
  expect(failed.container.textContent).toContain("~/.agnostic/mcp.yaml");
  failed.unmount();
});

it("opens the add dialog from the header and the remove dialog from a row", () => {
  const { container, unmount } = draw();
  const button = (label: string, root: ParentNode = container) =>
    [...root.querySelectorAll("button")].find((one) => one.textContent === label);
  click(button("Add connection") as HTMLButtonElement);
  expect(document.body.textContent).toContain("A value may be a literal or $NAME");
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  click(button("Remove…", find(container, '[data-connection="linear"]')) as HTMLButtonElement);
  expect(document.body.textContent).toContain("Remove linear?");
  unmount();
});

it("draws a /bots failure, except the one that means there are no bots", () => {
  const down = new DaemonApiError("bots/ could not be read", {
    code: "bots-unreadable",
    status: 500,
  });
  const failed = draw({ bots: null, botsError: down });
  expect(failed.container.textContent).toContain("bots/ could not be read");
  failed.unmount();
  const unset = new DaemonApiError("no memory folder", { code: "memory-not-set", status: 409 });
  const none = draw({ bots: [], botsError: unset });
  expect(none.container.textContent).not.toContain("no memory folder");
  none.unmount();
});
