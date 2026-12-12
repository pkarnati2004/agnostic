import type { MachineConfig } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { DEFAULT_CATALOG_STALE_DAYS } from "@agnostic/core/browser";
import { useEffect, useState } from "react";
import { Notice } from "../notice";
import type { ConnectionState } from "../store/workspace-state";
import { CatalogNotice } from "./catalog-notice";
import { DaemonBanner } from "./daemon-banner";

type CentreNoticesProps = {
  client: DaemonClient;
  /** The bootstrap failure, and only that: every other failure is in the page's task notices. */
  error: DaemonApiError | null;
  connection: ConnectionState;
  onRetry: () => void;
  now: number;
  config: MachineConfig | null;
};

/** The lines across the top of the centre: the daemon banner, a failed load, a stale catalog. */
export function CentreNotices(props: CentreNoticesProps) {
  const dropped = useDropped(props.connection);
  return (
    <>
      <DaemonBanner
        shown={props.error?.code === "daemon-unreachable" || dropped}
        onRetry={props.onRetry}
      />
      {/* The one failure with no task to sit on: the page never loaded. A daemon that did not
          answer is the banner's line, not a second one saying the same thing. */}
      <Notice error={props.error?.code === "daemon-unreachable" ? null : props.error} />
      <CatalogNotice
        client={props.client}
        now={props.now}
        staleDays={props.config?.catalogStaleDays ?? DEFAULT_CATALOG_STALE_DAYS}
      />
    </>
  );
}

// Long enough for `agn daemon restart` to come back inside the feed's own retry, so a restart the
// user asked for shows nothing (handoff pick 1).
const BANNER_DELAY_MS = 3_000;

/** Whether the feed has been off for long enough to be worth saying so. */
function useDropped(connection: ConnectionState): boolean {
  const [dropped, setDropped] = useState(false);
  useEffect(() => {
    if (connection !== "reconnecting") {
      setDropped(false);
      return;
    }
    const timer = setTimeout(() => setDropped(true), BANNER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [connection]);
  return dropped;
}
