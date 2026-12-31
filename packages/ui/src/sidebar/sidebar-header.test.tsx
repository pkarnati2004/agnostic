// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../components/tooltip";
import { render } from "../test/render";
import { paletteHint } from "./shortcut-hint";
import { SidebarHeader } from "./sidebar-header";

function header(handlers: {
  onNewTask?: () => void;
  onSearch?: () => void;
  onToggle?: () => void;
}) {
  const on = {
    onNewTask: handlers.onNewTask ?? vi.fn(),
    onSearch: handlers.onSearch ?? vi.fn(),
    onToggle: handlers.onToggle ?? vi.fn(),
  };
  return render(
    <TooltipProvider>
      <SidebarHeader {...on} />
    </TooltipProvider>,
  );
}

describe("SidebarHeader", () => {
  it("opens the command palette from the shortcut pill", () => {
    const onSearch = vi.fn();
    const { container, unmount } = header({ onSearch });
    const search = container.querySelector('button[aria-label="Search"]') as HTMLButtonElement;
    search.click();
    expect(onSearch).toHaveBeenCalledOnce();
    expect(search.textContent).toContain(paletteHint(navigator.platform));
    unmount();
  });

  it("collapses the sidebar from the toggle button", () => {
    const onToggle = vi.fn();
    const { container, unmount } = header({ onToggle });
    const toggle = container.querySelector(
      'button[aria-label="Hide the sidebar"]',
    ) as HTMLButtonElement;
    toggle.click();
    expect(onToggle).toHaveBeenCalledOnce();
    unmount();
  });
});
