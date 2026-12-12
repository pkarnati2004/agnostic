// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { LINEAR } from "./connection-fixture";
import { RemoveConnectionDialog } from "./remove-connection-dialog";

function draw(file: string | null) {
  return render(
    <RemoveConnectionDialog
      row={LINEAR}
      file={file}
      client={stubClient()}
      onOpenChange={vi.fn()}
      onRemoved={vi.fn()}
    />,
  );
}

it("reads as the design's confirmation, with Cancel and a Remove connection button", () => {
  const { unmount } = draw("/Users/you/.agnostic/mcp.yaml");
  const text = document.body.textContent ?? "";
  expect(text).toContain(
    "This takes linear out of /Users/you/.agnostic/mcp.yaml. A bot that names it is refused at its next run until you edit the bot or add the connection again. No secret is deleted.",
  );
  const labels = [...document.body.querySelectorAll("button")].map((one) => one.textContent);
  expect(labels).toContain("Cancel");
  expect(labels).toContain("Remove connection");
  unmount();
});

it("names ~/.agnostic/mcp.yaml before the list has answered", () => {
  const { unmount } = draw(null);
  expect(document.body.textContent).toContain("out of ~/.agnostic/mcp.yaml.");
  unmount();
});
