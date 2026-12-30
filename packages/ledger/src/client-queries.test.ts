import { ClientLimitsSchema, newId } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { LedgerError } from "./error.js";
import { openLedger } from "./ledger.js";

const DEFAULT_LIMITS = ClientLimitsSchema.parse({});

describe("client queries", () => {
  it("inserts, lists active vs all, rejects duplicate active name, allows reuse after revoke, and touches", () => {
    const ledger = openLedger(":memory:");
    try {
      const inserted = ledger.clients.insert({
        id: "c123456789",
        name: "rakazo",
        tokenDigest: "a".repeat(64),
        limits: DEFAULT_LIMITS,
        createdAt: "2026-10-01T10:00:00.000Z",
        lastUsedAt: null,
        revokedAt: null,
      });
      expect(inserted.name).toBe("rakazo");
      expect(ledger.clients.listActive()).toHaveLength(1);

      expect(() =>
        ledger.clients.insert({
          id: "c223456789",
          name: "rakazo",
          tokenDigest: "b".repeat(64),
          limits: DEFAULT_LIMITS,
          createdAt: "2026-10-01T10:01:00.000Z",
          lastUsedAt: null,
          revokedAt: null,
        }),
      ).toThrowError(expect.objectContaining({ code: "client-exists" }));

      ledger.clients.touch("c123456789", "2026-10-01T10:05:00.000Z");
      expect(ledger.clients.getActive("rakazo")?.lastUsedAt).toBe("2026-10-01T10:05:00.000Z");

      const revoked = ledger.clients.revoke("rakazo", "2026-10-01T10:06:00.000Z");
      expect(revoked.revokedAt).toBe("2026-10-01T10:06:00.000Z");
      expect(ledger.clients.listActive()).toHaveLength(0);
      expect(ledger.clients.list()).toHaveLength(1);

      expect(() => ledger.clients.revoke("rakazo")).toThrowError(LedgerError);

      // Reusing a revoked name succeeds because the unique index covers active rows only.
      ledger.clients.insert({
        id: "c323456789",
        name: "rakazo",
        tokenDigest: "c".repeat(64),
        limits: DEFAULT_LIMITS,
        createdAt: "2026-10-01T10:07:00.000Z",
        lastUsedAt: null,
        revokedAt: null,
      });
      expect(ledger.clients.listActive()).toHaveLength(1);
      expect(ledger.clients.list()).toHaveLength(2);
    } finally {
      ledger.close();
    }
  });

  it("counts only open (queued, running, waiting) tasks started by a client", () => {
    const ledger = openLedger(":memory:");
    try {
      const repoId = newId();
      ledger.repos.insert({
        id: repoId,
        path: "/repo",
        kind: "git",
        name: "api",
        addedAt: "2026-10-01T10:00:00.000Z",
        status: "active",
      });
      const mkTask = (status: "queued" | "running" | "waiting" | "done") => {
        const id = newId();
        return ledger.tasks.insert({
          id,
          repoId,
          title: id,
          prompt: "p",
          profileId: "claude-code:default:native",
          worktreePath: null,
          branch: null,
          status,
          origin: "client",
          baseCommit: null,
          compareId: null,
          bot: null,
          startedBy: "rakazo",
          createdAt: "2026-10-01T10:00:00.000Z",
          updatedAt: "2026-10-01T10:00:00.000Z",
        });
      };
      mkTask("queued");
      mkTask("running");
      mkTask("waiting");
      mkTask("done");
      expect(ledger.tasks.countOpen("rakazo")).toBe(3);
      expect(ledger.tasks.countOpen("other")).toBe(0);
    } finally {
      ledger.close();
    }
  });
});
