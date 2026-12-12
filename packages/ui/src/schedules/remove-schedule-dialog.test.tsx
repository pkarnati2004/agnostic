// @vitest-environment happy-dom
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { click, render } from "../test/render";
import { button, stubClient } from "../test/workspace-fixture";
import { RemoveScheduleDialog } from "./remove-schedule-dialog";
import { scheduleRow } from "./schedule-fixture";

describe("RemoveScheduleDialog", () => {
  it("names the bot and trigger, and removes on confirm only", async () => {
    const removeSchedule = vi.fn(() => Promise.resolve({ schedule: scheduleRow() }));
    const onRemoved = vi.fn();
    const onOpenChange = vi.fn();
    const { unmount } = render(
      <RemoveScheduleDialog
        row={scheduleRow()}
        client={stubClient({ removeSchedule })}
        onOpenChange={onOpenChange}
        onRemoved={onRemoved}
      />,
    );
    expect(document.body.textContent).toContain("Remove this schedule?");
    expect(document.body.textContent).toContain("daily · every 1h. Runs it started stay.");
    click(button("Cancel"));
    expect(removeSchedule).not.toHaveBeenCalled();
    await act(async () => click(button("Remove schedule")));
    expect(removeSchedule).toHaveBeenCalledWith("sch1");
    expect(onRemoved).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    unmount();
  });

  it("keeps a refusal in the dialog", async () => {
    const refusal = new DaemonApiError("no schedule sch1", {
      code: "schedule-not-found",
      status: 404,
      hint: "Run agn schedule list.",
    });
    const onRemoved = vi.fn();
    const { unmount } = render(
      <RemoveScheduleDialog
        row={scheduleRow()}
        client={stubClient({ removeSchedule: () => Promise.reject(refusal) })}
        onOpenChange={vi.fn()}
        onRemoved={onRemoved}
      />,
    );
    await act(async () => click(button("Remove schedule")));
    expect(document.body.textContent).toContain("no schedule sch1");
    expect(onRemoved).not.toHaveBeenCalled();
    unmount();
  });
});
