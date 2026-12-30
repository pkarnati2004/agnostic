// @vitest-environment happy-dom

import type { DoctorResponse } from "@agnostic/core";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { click, render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { OnboardingFlow } from "./onboarding-flow";

const DOCTOR_REPORT = {
  harnesses: [
    {
      harness: "claude-code",
      name: "Claude Code",
      binary: "claude",
      path: "/usr/local/bin/claude",
      version: "2.1.0",
      login: "logged-in",
      billing: "subscription",
      tier: 1,
      support: "full",
      models: ["opus"],
      modelSource: "probe",
      planVendor: "anthropic",
      limitSource: null,
      usageSource: "transcripts",
      plan: { value: "max", source: "detected", known: true, confirmed: true, overridden: null },
      limitCapture: "all-sessions",
    },
  ],
} as unknown as DoctorResponse;

describe("OnboardingFlow", () => {
  it("lists detected agents from doctor and steps through projects and memory init", async () => {
    const onMemoryReady = vi.fn();
    const onDismiss = vi.fn();
    const client = stubClient({
      doctor: () => Promise.resolve(DOCTOR_REPORT),
      memoryInit: () =>
        Promise.resolve({ path: "/Users/test/agnostic-memory", writes: [], previous: null }),
    });
    const { container, unmount } = render(
      <OnboardingFlow
        client={client}
        repos={[]}
        memoryConfigured={false}
        onAddRepo={vi.fn()}
        onMemoryReady={onMemoryReady}
        onDismiss={onDismiss}
      />,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Claude Code");
    expect(container.textContent).toContain("max");

    const next1 = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Continue to projects"),
    ) as HTMLButtonElement;
    click(next1);

    const next2 = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Continue to memory"),
    ) as HTMLButtonElement;
    click(next2);

    const initBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Create ~/agnostic-memory"),
    ) as HTMLButtonElement;
    await act(async () => {
      initBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onMemoryReady).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("/Users/test/agnostic-memory");

    const doneBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Open workspace"),
    ) as HTMLButtonElement;
    click(doneBtn);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    unmount();
  });
});
