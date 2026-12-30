import { ProcessError, type run } from "@agnostic/core";
import { describe, expect, it, vi } from "vitest";
import type { Logger } from "./log.js";
import { SecretError } from "./secret-store.js";
import { keychainStore } from "./secret-store-keychain.js";

type Recorded = { command: string; args: string[]; input?: string };

const stubLog: Logger = {
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  close: async () => undefined,
};

function recordingRun(handler: (call: Recorded) => { stdout?: string; exitCode?: number }): {
  runFn: typeof run;
  calls: Recorded[];
} {
  const calls: Recorded[] = [];
  const runFn = (async (command, args = [], opts) => {
    const call: Recorded = { command, args: [...args], input: opts?.input };
    calls.push(call);
    const res = handler(call);
    if ((res.exitCode ?? 0) !== 0) {
      throw new ProcessError("security failed", {
        code: "process-failed",
        command,
        args: [...args],
        exitCode: res.exitCode ?? 1,
        stderr: "",
      });
    }
    return { stdout: res.stdout ?? "", stderr: "", exitCode: 0, durationMs: 0 };
  }) as typeof run;
  return { runFn, calls };
}

describe("keychainStore", () => {
  it("writes hex via security -i stdin and never puts the secret value in argv", async () => {
    const SECRET = "super-secret-token-xyz";
    const { runFn, calls } = recordingRun(() => ({}));
    const store = keychainStore(runFn, stubLog);

    await store.set("LINEAR_API_KEY", SECRET);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.command).toBe("/usr/bin/security");
    expect(calls[0]?.args).toEqual(["-i"]);
    expect(calls[0]?.args.join(" ")).not.toContain(SECRET);
    const expectedHex = Buffer.from(SECRET, "utf8").toString("hex");
    expect(calls[0]?.input).toContain(`-a LINEAR_API_KEY -X ${expectedHex}`);
    expect(calls[0]?.input).not.toContain(SECRET);
  });

  it("maps exit 44 to null on get and false on remove, and exit 36 to secret-store-locked", async () => {
    const notFound = recordingRun(() => ({ exitCode: 44 }));
    const store44 = keychainStore(notFound.runFn, stubLog);
    expect(await store44.get("MISSING")).toBeNull();
    expect(await store44.remove("MISSING")).toBe(false);
    expect(await store44.list()).toBeNull();

    const locked = recordingRun(() => ({ exitCode: 36 }));
    const store36 = keychainStore(locked.runFn, stubLog);
    await expect(store36.get("ANY")).rejects.toThrowError(SecretError);
    await expect(store36.get("ANY")).rejects.toMatchObject({ code: "secret-store-locked" });
  });
});
