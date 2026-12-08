import {
  errorMessage,
  probeService,
  type ServiceDeps,
  serviceManager,
  serviceName,
} from "@agnostic/core";
import { dryRunService, installService, uninstallService } from "./service-lifecycle.js";

/** `agnd install`: the dry run prints the file and the commands; the real one what it did. */
export async function install(opts: {
  entry: string[];
  deps: ServiceDeps;
  dryRun: boolean;
  port: number | undefined;
}): Promise<void> {
  const env = process.env;
  if (opts.dryRun) {
    const plan = dryRunService({ entry: opts.entry, env, deps: opts.deps });
    write(`would write ${plan.file}`);
    process.stdout.write(plan.text);
    write("then run:");
    for (const command of plan.commands) {
      write(`  ${command}`);
    }
    return;
  }
  const port = opts.port === undefined ? {} : { port: opts.port };
  const result = await installService({ entry: opts.entry, env, deps: opts.deps, ...port });
  if (result.stoppedPid !== null) {
    write(`stopped the daemon agn started in a terminal (pid ${result.stoppedPid})`);
  }
  write(`wrote ${result.file}`);
  const { platform } = serviceManager(opts.deps.platform);
  write(`agnd running pid=${result.info.pid} port=${result.info.port} under ${platform}`);
}

export async function uninstall(deps: ServiceDeps): Promise<void> {
  const { file } = await uninstallService({ deps });
  write(`removed ${file}; agnd stopped. agn daemon start runs it from a terminal again.`);
}

/** The one line `agnd status` adds; a manager that cannot be asked is reported, not fatal. */
export async function serviceLine(deps: ServiceDeps, daemonPid: number | null): Promise<string> {
  try {
    const probe = await probeService(deps);
    if (!probe.installed || probe.platform === null) {
      return "service: not installed";
    }
    const name = `${probe.platform} ${serviceName(probe.platform)}`;
    const loaded = probe.loaded ? "loaded" : "not loaded";
    const other = probe.pid !== null && probe.pid !== daemonPid ? " (not this daemon)" : "";
    return `service: ${name}, ${loaded}, pid ${probe.pid ?? "-"}${other}`;
  } catch (cause) {
    return `service: unknown (${errorMessage(cause)})`;
  }
}

function write(line: string): void {
  process.stdout.write(`${line}\n`);
}
