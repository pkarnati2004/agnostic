import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type AgnosticPaths, type RunRecord, RunRecordSchema, runDir } from "@agnostic/core";

/** `<runs>/<id>/`: the run directory for a home run, beside the worktree for a repo run. */
export async function writeRunFiles(
  paths: AgnosticPaths,
  taskId: string,
  record: RunRecord,
  result: string | null,
): Promise<void> {
  const dir = runDir(paths, taskId);
  await mkdir(dir, { recursive: true });
  if (result !== null) {
    await writeFile(join(dir, "result.md"), result, "utf8");
  }
  const parsed = RunRecordSchema.parse(record);
  await writeFile(join(dir, "run.json"), `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
}

/** For a run whose exit nobody read: there is no result, exit code or session id to add. */
export async function recordStopped(paths: AgnosticPaths, taskId: string): Promise<void> {
  const text = await readFile(join(runDir(paths, taskId), "run.json"), "utf8");
  const record = RunRecordSchema.parse(JSON.parse(text));
  // The runner wrote its own ending before the daemon lost it, and that ending stands.
  if (record.status !== "running") {
    return;
  }
  const stopped: RunRecord = {
    ...record,
    status: "stopped",
    failure: null,
    endedAt: new Date().toISOString(),
  };
  await writeRunFiles(paths, taskId, stopped, null);
}
