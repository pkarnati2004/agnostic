import { chmod, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "./log.js";
import { fileStore } from "./secret-store-file.js";

const dirs: string[] = [];

afterEach(async () => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

function stubLog() {
  const warnings: string[] = [];
  const log: Logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: (message) => warnings.push(message),
    error: vi.fn(),
    close: async () => undefined,
  };
  return { log, warnings };
}

describe("fileStore", () => {
  it("writes 0600 files under a 0700 directory, reads, lists and removes them", async () => {
    const base = await mkdtemp(join(tmpdir(), "agn-sec-file-"));
    dirs.push(base);
    const dir = join(base, "secrets");
    const { log } = stubLog();
    const store = fileStore(dir, log);

    expect(await store.list()).toEqual([]);
    expect(await store.get("LINEAR_API_KEY")).toBeNull();

    await store.set("LINEAR_API_KEY", "secret-val-1");
    expect((await stat(dir)).mode & 0o777).toBe(0o700);
    expect((await stat(join(dir, "LINEAR_API_KEY"))).mode & 0o777).toBe(0o600);
    expect(await store.get("LINEAR_API_KEY")).toBe("secret-val-1");
    expect(await store.list()).toEqual(["LINEAR_API_KEY"]);

    await store.set("LINEAR_API_KEY", "secret-val-2");
    expect(await store.get("LINEAR_API_KEY")).toBe("secret-val-2");

    expect(await store.remove("LINEAR_API_KEY")).toBe(true);
    expect(await store.remove("LINEAR_API_KEY")).toBe(false);
    expect(await store.get("LINEAR_API_KEY")).toBeNull();
  });

  it("warns when a secret file has permissions wider than 0600", async () => {
    const base = await mkdtemp(join(tmpdir(), "agn-sec-perm-"));
    dirs.push(base);
    const dir = join(base, "secrets");
    const { log, warnings } = stubLog();
    const store = fileStore(dir, log);

    await store.set("WIDE_KEY", "val");
    await chmod(join(dir, "WIDE_KEY"), 0o644);
    expect(await store.get("WIDE_KEY")).toBe("val");
    expect(warnings.some((w) => w.includes("0600"))).toBe(true);
  });
});
