import type { DoctorResponse, RepoListRow } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { Check, FolderPlus, RefreshCw, Sparkles } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "../components/button";
import { HarnessMark } from "../profile/harness-mark";

type OnboardingFlowProps = {
  client: DaemonClient;
  repos: RepoListRow[];
  memoryConfigured: boolean;
  onAddRepo: () => void;
  onMemoryReady: () => void;
  onDismiss: () => void;
};

/**
 * Compact 3-step Liquid Glass onboarding card: shows detected agents and tmux from `POST /doctor`,
 * lets the user add a project, and optionally initializes `~/agnostic-memory`.
 */
export function OnboardingFlow(props: OnboardingFlowProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [doctor, setDoctor] = useState<DoctorResponse | null>(null);
  const [doctorError, setDoctorError] = useState(false);
  const [checking, setChecking] = useState(false);
  const [initBusy, setInitBusy] = useState(false);
  const [initMessage, setInitMessage] = useState<string | null>(null);

  const check = useCallback(() => {
    setChecking(true);
    setDoctorError(false);
    props.client
      .doctor({})
      .then(
        (res) => setDoctor(res),
        () => setDoctorError(true),
      )
      .finally(() => setChecking(false));
  }, [props.client]);

  useEffect(() => {
    check();
  }, [check]);

  const initMemory = () => {
    setInitBusy(true);
    setInitMessage(null);
    props.client
      .memoryInit({})
      .then(
        (res) => {
          setInitMessage(`Memory folder ready at ${res.path}`);
          props.onMemoryReady();
        },
        (err: unknown) =>
          setInitMessage(err instanceof Error ? err.message : "Could not create memory folder."),
      )
      .finally(() => setInitBusy(false));
  };

  const detected = doctor?.harnesses.filter((h) => h.path !== null) ?? [];

  return (
    <section
      aria-label="Workspace onboarding"
      className="glass-card flex w-full flex-col gap-4 rounded-2xl border border-border p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-ring" />
          <h2 className="type-serif font-semibold text-[18px]">Set up agnostic</h2>
        </div>
        <div className="flex items-center gap-1 text-xs">
          {([1, 2, 3] as const).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setStep(n)}
              className={
                step === n
                  ? "rounded-full bg-primary px-2.5 py-1 font-medium text-primary-foreground"
                  : "rounded-full px-2.5 py-1 text-muted-foreground hover:text-foreground"
              }
            >
              {n}. {n === 1 ? "Agents" : n === 2 ? "Projects" : "Memory"}
            </button>
          ))}
        </div>
      </div>

      {step === 1 && (
        <StepAgents
          doctor={doctor}
          doctorError={doctorError}
          detected={detected}
          checking={checking}
          onRecheck={check}
          onNext={() => setStep(2)}
        />
      )}
      {step === 2 && (
        <StepProjects
          repos={props.repos}
          onAddRepo={props.onAddRepo}
          onBack={() => setStep(1)}
          onNext={() => setStep(3)}
        />
      )}
      {step === 3 && (
        <StepMemory
          configured={props.memoryConfigured || initMessage !== null}
          busy={initBusy}
          message={initMessage}
          onInit={initMemory}
          onBack={() => setStep(2)}
          onFinish={props.onDismiss}
        />
      )}
    </section>
  );
}

function StepAgents(props: {
  doctor: DoctorResponse | null;
  doctorError: boolean;
  detected: DoctorResponse["harnesses"];
  checking: boolean;
  onRecheck: () => void;
  onNext: () => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-[13px]">
        agnostic reads the coding CLIs already signed in on this machine. No API keys required.
      </p>
      <div className="divide-y divide-border rounded-xl border border-border bg-background/50">
        {props.doctor === null && !props.doctorError && (
          <div className="px-3.5 py-3 text-muted-foreground text-xs">
            Detecting installed agents and tmux…
          </div>
        )}
        {props.doctorError && (
          <div className="px-3.5 py-3 text-muted-foreground text-xs">
            Could not check installed agents right now. Use Recheck when the daemon is ready.
          </div>
        )}
        {props.doctor !== null && props.detected.length === 0 && (
          <div className="px-3.5 py-3 text-muted-foreground text-xs">
            No supported CLI agents detected on PATH yet.
          </div>
        )}
        {props.detected.map((item) => (
          <div key={item.harness} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <span className="flex items-center gap-2.5 text-[13px]">
              <HarnessMark harness={item.harness} />
              <span className="font-medium">{item.name}</span>
              {item.version !== null && (
                <span className="text-muted-foreground type-mono">{item.version}</span>
              )}
              {item.plan !== null && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                  {item.plan.value}
                </span>
              )}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] text-[var(--status-running)]">
              <Check className="size-3" />
              Ready
            </span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between pt-1">
        <Button size="sm" variant="ghost" disabled={props.checking} onClick={props.onRecheck}>
          <RefreshCw />
          Recheck
        </Button>
        <Button size="sm" onClick={props.onNext}>
          Continue to projects
        </Button>
      </div>
    </div>
  );
}

function StepProjects(props: {
  repos: RepoListRow[];
  onAddRepo: () => void;
  onBack: () => void;
  onNext: () => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-[13px]">
        Add a git repository or folder from this machine, or skip and add one later.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={props.onAddRepo}>
          <FolderPlus />
          Add a project folder
        </Button>
        {props.repos.length > 0 && (
          <span className="text-muted-foreground text-xs">
            {props.repos.length} project{props.repos.length === 1 ? "" : "s"} registered
          </span>
        )}
      </div>
      <div className="flex items-center justify-between pt-1">
        <Button size="sm" variant="ghost" onClick={props.onBack}>
          Back
        </Button>
        <Button size="sm" onClick={props.onNext}>
          Continue to memory
        </Button>
      </div>
    </div>
  );
}

function StepMemory(props: {
  configured: boolean;
  busy: boolean;
  message: string | null;
  onInit: () => void;
  onBack: () => void;
  onFinish: () => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-[13px]">
        A plain Markdown folder shared by your tasks, bots, and optional boards. Works with Obsidian
        or any editor.
      </p>
      {props.message !== null && (
        <p className="text-xs text-[var(--status-running)]">{props.message}</p>
      )}
      <div className="flex items-center justify-between pt-1">
        <Button size="sm" variant="ghost" onClick={props.onBack}>
          Back
        </Button>
        <div className="flex items-center gap-2">
          {!props.configured && (
            <Button size="sm" variant="outline" disabled={props.busy} onClick={props.onInit}>
              Create ~/agnostic-memory
            </Button>
          )}
          <Button size="sm" onClick={props.onFinish}>
            {props.configured ? "Open workspace" : "Skip for now"}
          </Button>
        </div>
      </div>
    </div>
  );
}
