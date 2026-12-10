import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type AgnosticPaths,
  describeIssues,
  errorMessage,
  type RunRecord,
  RunRecordSchema,
  readTextFile,
  runDir,
} from "@agnostic/core";
import { DaemonError } from "./error.js";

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

/** Null when there is no run.json, which is an --attach run; a file that does not parse throws. */
export async function readRunRecord(
  paths: AgnosticPaths,
  taskId: string,
): Promise<RunRecord | null> {
  const file = join(runDir(paths, taskId), "run.json");
  const text = await readTextFile(file);
  if (text === null) {
    return null;
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (cause) {
    throw recordInvalid(file, errorMessage(cause), cause);
  }
  const parsed = RunRecordSchema.safeParse(json);
  if (!parsed.success) {
    throw recordInvalid(file, describeIssues(parsed.error), parsed.error);
  }
  return parsed.data;
}

export function readResult(paths: AgnosticPaths, taskId: string): Promise<string | null> {
  return readTextFile(join(runDir(paths, taskId), "result.md"));
}

export function resultExists(paths: AgnosticPaths, taskId: string): Promise<boolean> {
  return stat(join(runDir(paths, taskId), "result.md")).then(
    (stats) => stats.isFile(),
    () => false,
  );
}

function recordInvalid(file: string, detail: string, cause: unknown): DaemonError {
  return new DaemonError(`${file} is not a run record: ${detail}`, {
    code: "run-record-invalid",
    hint: "The file was changed outside agn; `agn task delete` removes the run and its directory.",
    cause,
  });
}
