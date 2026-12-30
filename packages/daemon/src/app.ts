import type { CatalogSource } from "@agnostic/catalog";
import type {
  AgnosticPaths,
  Editor,
  ExecutorProvider,
  HostReport,
  RemoteReport,
  run as runProcess,
  ServiceReport,
  TmuxReport,
} from "@agnostic/core";
import { errorMessage } from "@agnostic/core";
import type { Ledger } from "@agnostic/ledger";
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { createContext } from "./app-context.js";
import { bearerAuth } from "./auth.js";
import type { CatalogChecker } from "./catalog-check.js";
import type { CatalogStore } from "./catalog-store.js";
import type { Clock } from "./clock.js";
import type { Detection, DetectionCache } from "./detection-cache.js";
import { errorBody, noRoute } from "./error.js";
import type { EventFeed } from "./event-feed.js";
import { type Logger, requestLog } from "./log.js";
import type { NativeResumeWatch } from "./native-resume-watch.js";
import { originCheck } from "./origin.js";
import { adoptRoutes } from "./routes/adopt.js";
import { botRoutes } from "./routes/bots.js";
import { branchRoutes } from "./routes/branch.js";
import { catalogRoutes } from "./routes/catalog.js";
import { changesRoutes } from "./routes/changes.js";
import { clientRoutes } from "./routes/clients.js";
import { compareRoutes } from "./routes/compares.js";
import { configRoutes } from "./routes/config.js";
import { connectionRoutes } from "./routes/connections.js";
import { editorRoutes } from "./routes/editors.js";
import { eventRoutes } from "./routes/events.js";
import { healthRoutes } from "./routes/health.js";
import { hookRoutes } from "./routes/hooks.js";
import { mcpRoutes } from "./routes/mcp.js";
import { memoryRoutes } from "./routes/memory.js";
import { outcomeRoutes } from "./routes/outcomes.js";
import { profileRoutes } from "./routes/profiles.js";
import { recommendRoutes } from "./routes/recommend.js";
import { remoteRoutes } from "./routes/remote.js";
import { repoRoutes } from "./routes/repos.js";
import { scheduleRoutes } from "./routes/schedules.js";
import { secretRoutes } from "./routes/secrets.js";
import { specRoutes } from "./routes/spec.js";
import { syncRoutes } from "./routes/sync.js";
import { taskRoutes } from "./routes/tasks.js";
import { uiRoutes } from "./routes/ui.js";
import { usageRoutes } from "./routes/usage.js";
import type { WatchFn } from "./schedule-watch.js";
import type { Scheduler } from "./scheduler.js";
import type { SecretStore } from "./secret-store.js";
import type { TaskLifecycle } from "./task-lifecycle.js";
import { createTerminalSocket, type UpgradeHandler } from "./terminal-socket.js";
import type { UsageScanner } from "./usage-scan.js";
import type { VerdictSweep } from "./verdict-sweep.js";

export type DaemonDeps = {
  ledger: Ledger;
  paths: AgnosticPaths;
  token: string;
  log: Logger;
  version: string;
  startedAt: string;
  /** The bound port, which is only known after listen when the caller asked for port 0. */
  port: () => number;
  /** Injected, so a test never detects a real harness and never runs a real probe. */
  detect: () => Promise<Detection>;
  /** Scanned per open request rather than cached: an editor installed today is there today. */
  detectEditors: () => Promise<Editor[]>;
  /** Loaded at start and reloaded after a download, so an update needs no restart. */
  catalog: CatalogStore;
  /** The URLs the daily check reads; `AGNOSTIC_CATALOG_URL` points them at a mirror or a test. */
  catalogSource: CatalogSource;
  /** `catalog_check` in config.yaml: false means agn never reaches out on its own (ADR 002). */
  catalogCheck: boolean;
  /** Owned by the caller: its exit watcher and its tmux clients outlive any one request. */
  executor: ExecutorProvider;
  /** Asked by `agn doctor`: whether the running tmux server predates the settings agn writes now. */
  tmuxConfigStale: () => Promise<boolean>;
  /** What `tmux -V` answers on the daemon's PATH; read per doctor call, never cached. */
  tmuxVersion: () => Promise<TmuxReport>;
  /** Whether a login service runs agnd; read per doctor call from the daemon's own user. */
  service: () => Promise<ServiceReport>;
  /** Whether Tailscale Serve is forwarding `/mcp`; read per doctor call. */
  remote: () => Promise<RemoteReport>;
  /** Whether the machine can sleep and whether agnd is in a container; read per doctor call. */
  host: () => Promise<HostReport>;
  /** The active secret store (keychain or 0600 files), read per call so config changes apply. */
  secretStore: () => Promise<SecretStore>;
  /** Process runner used for `tailscale` commands; injected so tests never touch real Tailscale. */
  runProcess: typeof runProcess;
  /** Poll interval for `agn_wait` over `/mcp`, overridden in tests. */
  mcpPollMs?: number;
  /** The base environment every harness is launched with: the daemon's own, scrubbed. */
  env: Record<string, string>;
  /** The user's home, where the harnesses keep their auth files. */
  home: string;
  /** Where `packages/ui/dist` sits, or null when the workspace has not been built. */
  uiDist: string | null;
  /** Owned by the caller: it polls the ledger, so it has to stop before the ledger closes. */
  feed: EventFeed;
  /** Owned by the caller for the same reason: its timer writes outcome rows (ADR 022). */
  verdicts: VerdictSweep;
  heartbeatMs?: number;
  /** How long a headless spec call may take before it is given up on; 90 s unless a test says. */
  specTimeoutMs?: number;
  /** How long an unattended bot run may take before it is ended; 30 min unless a test says. */
  botRunTimeoutMs?: number;
  /** The schedules' time and timers; the real clock unless a test moves time itself. */
  clock?: Clock;
  /** `fs.watch` unless a test stands in for it, to see a watch closed or make one throw. */
  watch?: WatchFn;
};

/** What a route gets: the deps plus the things the app owns for the life of the process. */
export type DaemonContext = DaemonDeps & {
  detection: DetectionCache;
  lifecycle: TaskLifecycle;
  usage: UsageScanner;
  /** Watches a native resume until a hook proves the id it was launched with (ADR 008). */
  resumeWatch: NativeResumeWatch;
  catalogChecker: CatalogChecker;
  clock: Clock;
  scheduler: Scheduler;
};

/**
 * The app owns the catalog checker, the terminal sockets and the closes still running, so the
 * caller gets back what it has to close, and the upgrade handler to put on its own http server.
 */
export function createApp(deps: DaemonDeps): {
  app: Hono;
  close: () => Promise<void>;
  upgrade: UpgradeHandler;
} {
  const ctx = createContext(deps);
  const terminalSocket = createTerminalSocket(ctx);

  const app = new Hono();
  app.use("*", requestLog(deps.log));
  // Before the token check, and over /health too: a foreign page learns nothing, not even the home.
  app.use("*", originCheck(deps.port));
  app.use("*", bearerAuth(deps.token));
  app.route("/", healthRoutes(ctx));
  app.route("/", repoRoutes(ctx));
  app.route("/", taskRoutes(ctx));
  app.route("/", compareRoutes(ctx));
  app.route("/", adoptRoutes(ctx));
  app.route("/", profileRoutes(ctx));
  app.route("/", recommendRoutes(ctx));
  app.route("/", specRoutes(ctx));
  app.route("/", editorRoutes(ctx));
  app.route("/", changesRoutes(ctx));
  app.route("/", branchRoutes(ctx));
  app.route("/", eventRoutes(ctx));
  app.route("/", hookRoutes(ctx));
  app.route("/", syncRoutes(ctx));
  app.route("/", usageRoutes(ctx));
  app.route("/", outcomeRoutes(ctx));
  app.route("/", catalogRoutes(ctx));
  app.route("/", configRoutes(ctx));
  app.route("/", connectionRoutes(ctx));
  app.route("/", secretRoutes(ctx));
  app.route("/", clientRoutes(ctx));
  app.route("/", mcpRoutes(ctx));
  app.route("/", remoteRoutes(ctx));
  app.route("/", memoryRoutes(ctx));
  app.route("/", botRoutes(ctx));
  app.route("/", scheduleRoutes(ctx));
  app.route("/", uiRoutes(ctx));

  app.notFound((c) => {
    const { status, body } = errorBody(noRoute(c.req.path));
    return c.json(body, status as ContentfulStatusCode);
  });
  app.onError((err, c) => {
    const { status, body } = errorBody(err);
    if (status >= 500) {
      // The client is told "internal error"; the only place the real one exists is this line.
      deps.log.error(`unhandled ${c.req.method} ${c.req.path}`, { message: errorMessage(err) });
    }
    return c.json(body, status as ContentfulStatusCode);
  });
  return {
    app,
    upgrade: terminalSocket.upgrade,
    // The sockets go first: an upgraded socket is not an http connection, so the server's own
    // `closeAllConnections` never sees it and `close` would wait for it forever. A close that is
    // still scanning writes through the ledger, so the caller's shutdown waits for it last, after
    // the unattended runs are stopped and recorded, since each one's close starts one more.
    close: async () => {
      terminalSocket.close();
      await ctx.scheduler.close();
      ctx.catalogChecker.close();
      await ctx.lifecycle.stopTracked();
      await ctx.lifecycle.drain();
    },
  };
}
