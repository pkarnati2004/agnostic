const GLASS_KEY = "agn.glass";

export type GlassMode = "liquid" | "reduced";

export function readGlassMode(storage: Storage): GlassMode {
  try {
    return storage.getItem(GLASS_KEY) === "reduced" ? "reduced" : "liquid";
  } catch {
    return "liquid";
  }
}

export function applyGlassMode(root: HTMLElement, storage: Storage, mode: GlassMode): void {
  if (mode === "reduced") {
    root.setAttribute("data-glass", "reduced");
  } else {
    root.removeAttribute("data-glass");
  }
  try {
    storage.setItem(GLASS_KEY, mode);
  } catch {
    // Blocked storage only loses persistence across reloads.
  }
}
