const GLASS_KEY = "agn.glass";
const BACKDROP_KEY = "agn.backdrop";

export type GlassMode = "liquid" | "reduced";
export type BackdropMode = "prismatic" | "alpine";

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

export function readBackdropMode(storage: Storage): BackdropMode {
  try {
    return storage.getItem(BACKDROP_KEY) === "alpine" ? "alpine" : "prismatic";
  } catch {
    return "prismatic";
  }
}

export function applyBackdropMode(root: HTMLElement, storage: Storage, mode: BackdropMode): void {
  if (mode === "alpine") {
    root.setAttribute("data-backdrop", "alpine");
  } else {
    root.removeAttribute("data-backdrop");
  }
  try {
    storage.setItem(BACKDROP_KEY, mode);
  } catch {
    // Blocked storage only loses persistence across reloads.
  }
}
