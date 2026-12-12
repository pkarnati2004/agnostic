// @vitest-environment happy-dom
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { bot } from "../settings/connection-fixture";
import { click, render } from "../test/render";
import { button, stubClient } from "../test/workspace-fixture";
import { RemoveBotDialog } from "./remove-bot-dialog";

const DAILY = bot("daily", []);

describe("RemoveBotDialog", () => {
  it("draws nothing with no bot to remove", () => {
    const { unmount } = render(
      <RemoveBotDialog
        bot={null}
        client={stubClient()}
        onOpenChange={vi.fn()}
        onRemoved={vi.fn()}
      />,
    );
    expect(document.body.textContent).not.toContain("Remove bot");
    unmount();
  });

  it("keeps a refusal in the dialog and calls nothing else", async () => {
    const refusal = new DaemonApiError("bot daily is not there", {
      code: "bot-not-found",
      status: 404,
    });
    const onRemoved = vi.fn();
    const onOpenChange = vi.fn();
    const { unmount } = render(
      <RemoveBotDialog
        bot={DAILY}
        client={stubClient({ removeBot: () => Promise.reject(refusal) })}
        onOpenChange={onOpenChange}
        onRemoved={onRemoved}
      />,
    );
    expect(document.body.textContent).toContain("Remove daily?");
    await act(async () => click(button("Remove bot")));
    expect(document.body.textContent).toContain("bot daily is not there");
    expect(onRemoved).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    unmount();
  });
});
