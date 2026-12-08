import type {
  AskCommitResponse,
  CreatePrRequest,
  CreatePrResponse,
  UpdateTaskResponse,
} from "./branch-api.js";
import type { ChangesResponse, DiffResponse } from "./changes-api.js";
import type {
  CompareResponse,
  PickCompareRequest,
  PickCompareResponse,
  StartCompareRequest,
  StartCompareResponse,
} from "./compare-api.js";
import type { Json } from "./daemon-transport.js";

export type BranchCalls = {
  /** What the task's branch changed against its base, and the facts the right panel's header shows. */
  taskChanges(id: string): Promise<ChangesResponse>;
  /** One file's unified patch, by the path `taskChanges` printed for it. */
  taskDiff(id: string, path: string): Promise<DiffResponse>;
  /** Pushes the task's branch to origin once and opens its pull request (ADR 036 Q5). */
  createPr(id: string, body: CreatePrRequest): Promise<CreatePrResponse>;
  /** Asks the agent itself to bring the branch up to date with its base (ADR 036 Q6). */
  updateTask(id: string): Promise<UpdateTaskResponse>;
  /** Asks the agent to commit its work, with the repo's prompt or agn's default. */
  commitTask(id: string): Promise<AskCommitResponse>;
  /** Runs one prompt on two to four profiles, a worktree and a branch each (ADR 036 Q7). */
  startCompare(repoId: string, body: StartCompareRequest): Promise<StartCompareResponse>;
  /** The siblings of one compare side by side, with what each has spent and changed. */
  getCompare(id: string): Promise<CompareResponse>;
  /** Keeps one sibling and cleans the rest; their branches stay. */
  pickCompare(id: string, body: PickCompareRequest): Promise<PickCompareResponse>;
};

export function branchCalls(json: Json): BranchCalls {
  const task = (id: string): string => `/tasks/${encodeURIComponent(id)}`;
  const compare = (id: string): string => `/compares/${encodeURIComponent(id)}`;
  return {
    taskChanges: (id) => json<ChangesResponse>("GET", `${task(id)}/changes`),
    taskDiff: (id, path) =>
      json<DiffResponse>("GET", `${task(id)}/diff?path=${encodeURIComponent(path)}`),
    createPr: (id, body) => json<CreatePrResponse>("POST", `${task(id)}/pr`, body),
    updateTask: (id) => json<UpdateTaskResponse>("POST", `${task(id)}/update`),
    commitTask: (id) => json<AskCommitResponse>("POST", `${task(id)}/commit`),
    startCompare: (repoId, body) =>
      json<StartCompareResponse>("POST", `/repos/${encodeURIComponent(repoId)}/compare`, body),
    getCompare: (id) => json<CompareResponse>("GET", compare(id)),
    pickCompare: (id, body) => json<PickCompareResponse>("POST", `${compare(id)}/pick`, body),
  };
}
