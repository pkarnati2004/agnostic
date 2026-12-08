import type {
  AdoptRequest,
  HooksInstallRequest,
  HooksInstallResponse,
  HooksUninstallResponse,
  InitRequest,
  InitResponse,
  RegisterRepoRequest,
  RegisterRepoResponse,
  RemoveRepoResponse,
  RepoListResponse,
  RepoResponse,
  SessionsResponse,
  TaskResponse,
} from "./daemon-api.js";
import type { Json } from "./daemon-transport.js";
import type { SpecRequest, SpecResponse } from "./spec-api.js";
import type { SyncRequest, SyncResponse } from "./sync-api.js";

export type RepoCalls = {
  /** Active repos only, unless `all`; a closed repo still resolves by id everywhere else. */
  listRepos(query?: { all?: boolean }): Promise<RepoListResponse>;
  closeRepo(id: string): Promise<RepoResponse>;
  openRepo(id: string): Promise<RepoResponse>;
  /** Hides the repo for good and deletes the worktrees agn made for its tasks (ADR 034). */
  removeRepo(id: string): Promise<RemoveRepoResponse>;
  registerRepo(body: RegisterRepoRequest): Promise<RegisterRepoResponse>;
  /** The harness processes running under `path`, for `agn adopt` to choose from. */
  listSessions(repoId: string, path: string): Promise<SessionsResponse>;
  adoptTask(repoId: string, body: AdoptRequest): Promise<TaskResponse>;
  /** A spec written by a headless agent, for the caller to approve before any task exists. */
  writeSpec(repoId: string, body: SpecRequest): Promise<SpecResponse>;
  /** Installs the status hook for one harness, or for every harness the repo could run. */
  installHooks(repoId: string, body: HooksInstallRequest): Promise<HooksInstallResponse>;
  /** Removes what `installHooks` wrote, for the same harness or for all of them. */
  uninstallHooks(repoId: string, body: HooksInstallRequest): Promise<HooksUninstallResponse>;
  /** Creates `.ag/`, seeding `instructions.md` from the repo's own instructions file. */
  initRepo(repoId: string, body: InitRequest): Promise<InitResponse>;
  /** Renders the generated instruction files; a dry run answers with the same plan unapplied. */
  syncRepo(repoId: string, body: SyncRequest): Promise<SyncResponse>;
};

export function repoCalls(json: Json): RepoCalls {
  const repo = (id: string): string => `/repos/${encodeURIComponent(id)}`;
  return {
    listRepos: (query) =>
      json<RepoListResponse>("GET", `/repos${query?.all === true ? "?all=1" : ""}`),
    closeRepo: (id) => json<RepoResponse>("POST", `${repo(id)}/close`),
    openRepo: (id) => json<RepoResponse>("POST", `${repo(id)}/open`),
    removeRepo: (id) => json<RemoveRepoResponse>("DELETE", repo(id)),
    registerRepo: (body) => json<RegisterRepoResponse>("POST", "/repos", body),
    listSessions: (repoId, path) =>
      json<SessionsResponse>("GET", `${repo(repoId)}/sessions?path=${encodeURIComponent(path)}`),
    adoptTask: (repoId, body) => json<TaskResponse>("POST", `${repo(repoId)}/adopt`, body),
    writeSpec: (repoId, body) => json<SpecResponse>("POST", `${repo(repoId)}/spec`, body),
    installHooks: (repoId, body) =>
      json<HooksInstallResponse>("POST", `${repo(repoId)}/hooks`, body),
    uninstallHooks: (repoId, body) =>
      json<HooksUninstallResponse>("DELETE", `${repo(repoId)}/hooks`, body),
    initRepo: (repoId, body) => json<InitResponse>("POST", `${repo(repoId)}/init`, body),
    syncRepo: (repoId, body) => json<SyncResponse>("POST", `${repo(repoId)}/sync`, body),
  };
}
