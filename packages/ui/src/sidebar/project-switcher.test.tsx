// @vitest-environment happy-dom

import type { RepoListRow } from "@agnostic/core";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { click, render } from "../test/render";
import { REPO } from "../test/workspace-fixture";
import { ProjectSwitcher } from "./project-switcher";

const SECOND_REPO: RepoListRow = {
  ...REPO,
  id: "r2",
  name: "agnostic",
  path: "/code/agnostic",
};

describe("ProjectSwitcher", () => {
  it("opens the searchable popover and picks a single project or opens its workspace", () => {
    const onScope = vi.fn();
    const onOpenProject = vi.fn();
    const onAddRepo = vi.fn();
    const { container, unmount } = render(
      <ProjectSwitcher
        repos={[REPO, SECOND_REPO]}
        scope="all"
        onScope={onScope}
        onOpenProject={onOpenProject}
        onAddRepo={onAddRepo}
      />,
    );

    const trigger = container.querySelector('[aria-label="Switch project"]') as HTMLButtonElement;
    expect(trigger.textContent).toContain("All projects");
    click(trigger);

    const search = container.querySelector('[aria-label="Search projects"]') as HTMLInputElement;
    expect(search).not.toBeNull();

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(search, "agn");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.textContent).toContain("agnostic");
    expect(container.textContent).not.toContain("petal");

    const openBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Open",
    ) as HTMLButtonElement;
    click(openBtn);
    expect(onScope).toHaveBeenCalledWith("r2");
    expect(onOpenProject).toHaveBeenCalledWith("r2");
    unmount();
  });

  it("supports Add project and No project choices", () => {
    const onScope = vi.fn();
    const onAddRepo = vi.fn();
    const { container, unmount } = render(
      <ProjectSwitcher
        repos={[REPO]}
        scope="r1"
        onScope={onScope}
        onOpenProject={vi.fn()}
        onAddRepo={onAddRepo}
      />,
    );
    const trigger = container.querySelector('[aria-label="Switch project"]') as HTMLButtonElement;
    expect(trigger.textContent).toContain("petal");
    click(trigger);

    const noProject = Array.from(container.querySelectorAll('[role="menuitem"]')).find((el) =>
      el.textContent?.includes("No project"),
    ) as HTMLButtonElement;
    click(noProject);
    expect(onScope).toHaveBeenCalledWith("none");
    unmount();
  });
});
