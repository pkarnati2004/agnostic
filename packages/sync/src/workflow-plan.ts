import { join } from "node:path";
import { readTextFile, type SyncWrite, type WorkflowTarget } from "@agnostic/core";
import { SyncError } from "./error.js";
import type { PlannedTarget } from "./sync-plan.js";
import { planWrites } from "./sync-plan.js";
import { agentFile, commandFile, type ResolvedWorkflow } from "./workflow-files.js";

export type WorkflowSyncInputs = {
  workflows: ResolvedWorkflow[];
  targets: WorkflowTarget[];
  existing: Record<string, string | null>;
};

/** Per workflow, per target in order: the agent files of the roles on that harness, then its command. */
export function planWorkflowSync(
  inputs: WorkflowSyncInputs,
  opts: { force: boolean },
): SyncWrite[] {
  return planWrites(plannedFiles(inputs.workflows, inputs.targets), inputs.existing, opts);
}

export async function readWorkflowExisting(
  repoPath: string,
  workflows: ResolvedWorkflow[],
  targets: WorkflowTarget[],
): Promise<Record<string, string | null>> {
  const existing: Record<string, string | null> = {};
  for (const planned of plannedFiles(workflows, targets)) {
    existing[planned.file] = await readTextFile(join(repoPath, planned.file));
  }
  return existing;
}

function plannedFiles(workflows: ResolvedWorkflow[], targets: WorkflowTarget[]): PlannedTarget[] {
  assertRolesUnique(workflows);
  return workflows.flatMap((workflow) =>
    targets.flatMap((target) => [
      ...workflow.roles
        .filter((role) => role.harness === target.harness)
        .map((role) => agentFile(target, workflow, role)),
      commandFile(target, workflow),
    ]),
  );
}

/**
 * Refused whatever harness each role resolved to, so a repo that syncs today does not fail
 * tomorrow when a recommendation moves both roles onto the same harness.
 */
function assertRolesUnique(workflows: ResolvedWorkflow[]): void {
  const owner = new Map<string, string>();
  for (const workflow of workflows) {
    for (const role of workflow.roles) {
      const first = owner.get(role.name);
      if (first !== undefined) {
        throw roleCollision(role.name, first, workflow.name);
      }
      owner.set(role.name, workflow.name);
    }
  }
}

function roleCollision(role: string, first: string, second: string): SyncError {
  return new SyncError(
    `role ${role} is declared in workflows ${first} and ${second}, and a role has one agent file per harness`,
    { code: "workflow-role-collision", hint: "Rename one of them." },
  );
}
