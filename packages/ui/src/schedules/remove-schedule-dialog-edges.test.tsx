// @vitest-environment happy-dom
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { click, render } from "../test/render";
import { button, stubClient } from "../test/workspace-fixture";
import { RemoveScheduleDialog } from "./remove-schedule-dialog";
import { scheduleRow } from "./schedule-fixture";

const WATCH = scheduleRow({
  bot: "triage",
  trigger: { kind: "watch", path: "/Users/me/inbox", quietMs: 30_000, gapMs: 300_000 },
});

function draw(client = stubClient(), row = scheduleRow()) {
  const on = { onOpenChange: vi.fn(), onRemoved: vi.fn() };
  const rendered = render(<RemoveScheduleDialog row={row} client={client} {...on} />);
  return { ...rendered, ...on };
}

describe("RemoveScheduleDialog", () => {
  it("draws nothing while no schedule is being removed", () => {
    const { container, unmount } = render(
      <RemoveScheduleDialog
        row={null}
        client={stubClient()}
        onOpenChange={vi.fn()}
        onRemoved={vi.fn()}
      />,
    );
    expect(container.textContent).toBe("");
    expect(document.body.textContent).not.toContain("Remove this schedule?");
    unmount();
  });

  it("names a watch schedule by its bot and folder", () => {
    const { unmount } = draw(stubClient(), WATCH);
    expect(document.body.textContent).toContain(
      "triage · watch /Users/me/inbox. Runs it started stay.",
    );
    unmount();
  });

  it("closes on Cancel without a request or a removal", () => {
    const removeSchedule = vi.fn();
    const { onOpenChange, onRemoved, unmount } = draw(stubClient({ removeSchedule }));
    click(button("Cancel"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(removeSchedule).not.toHaveBeenCalled();
    expect(onRemoved).not.toHaveBeenCalled();
    unmount();
  });

  it("sends one request for two clicks while the first is pending", () => {
    const removeSchedule = vi.fn(() => new Promise<never>(() => undefined));
    const { unmount } = draw(stubClient({ removeSchedule }));
    click(button("Remove schedule"));
    click(button("Remove schedule"));
    expect(removeSchedule).toHaveBeenCalledTimes(1);
    expect(button("Remove schedule").disabled).toBe(true);
    unmount();
  });

  it("stays open with the hint after a refusal, then removes on a retry", async () => {
    const refusal = new DaemonApiError("daemon busy", {
      code: "daemon-busy",
      status: 503,
      hint: "Try again.",
    });
    const removeSchedule = vi
      .fn()
      .mockRejectedValueOnce(refusal)
      .mockResolvedValueOnce({ schedule: scheduleRow() });
    const { onOpenChange, onRemoved, unmount } = draw(stubClient({ removeSchedule }));
    await act(async () => click(button("Remove schedule")));
    expect(document.body.textContent).toContain("Try again.");
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    await act(async () => click(button("Remove schedule")));
    expect(document.body.textContent).not.toContain("Try again.");
    expect(onRemoved).toHaveBeenCalledTimes(1);
    unmount();
  });
});
