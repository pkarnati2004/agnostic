export type TailscaleStatusState = "missing" | "signed-out" | "ready";

/** State of Tailscale Serve forwarding `/mcp` to the loopback daemon. */
export type RemoteResponse = {
  tailscale: {
    state: TailscaleStatusState;
    version: string | null;
    dnsName: string | null;
    https: boolean;
  };
  /** The `/mcp` handler as Tailscale reports it; `current` is false when it points at another port. */
  forward: { target: string; current: boolean } | null;
  /** `https://<dnsName>/mcp` when Tailscale is ready and `/mcp` is forwarded; null otherwise. */
  url: string | null;
  port: number;
};

/** Compact remote status carried on `DoctorResponse`. */
export type RemoteReport = {
  tailscale: TailscaleStatusState;
  enabled: boolean;
  url: string | null;
};
