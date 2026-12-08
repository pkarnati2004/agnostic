import type { CatalogResponse, CatalogRowsResponse, CatalogUpdateResponse } from "./catalog-api.js";
import type { ConfigPatchRequest, ConfigResponse } from "./config-api.js";
import type {
  EditorsResponse,
  HealthResponse,
  ProfilesResponse,
  RecommendRequest,
  RecommendResponse,
} from "./daemon-api.js";
import type { Json } from "./daemon-transport.js";
import type { DoctorRequest, DoctorResponse } from "./doctor-api.js";
import type { UsageResponse } from "./usage-api.js";

export type MachineCalls = {
  health(): Promise<HealthResponse>;
  profiles(): Promise<ProfilesResponse>;
  /** The pick for a prompt, with nothing started; the page aborts it on the next keystroke. */
  recommend(body: RecommendRequest, signal?: AbortSignal): Promise<RecommendResponse>;
  /** The editors this machine has, and which one an open with no `--editor` would use. */
  editors(): Promise<EditorsResponse>;
  doctor(request?: DoctorRequest): Promise<DoctorResponse>;
  /** Today's and this week's tokens per plan, from the transcripts on this machine. */
  usage(): Promise<UsageResponse>;
  /** The catalog rows behind a profile, marked where the last recommendation leaned on them. */
  catalogRows(profile: string): Promise<CatalogRowsResponse>;
  /** Which catalog is loaded and when it was last checked; reads a file, never the network. */
  catalog(): Promise<CatalogResponse>;
  /** Asks the published catalog whether it is newer, and downloads it when it is (ADR 002). */
  catalogUpdate(): Promise<CatalogUpdateResponse>;
  /** config.yaml as the daemon reads it, with its path. */
  config(): Promise<ConfigResponse>;
  /** The keys the caller changed; the rest of the file is kept. Answers with the new file. */
  patchConfig(body: ConfigPatchRequest): Promise<ConfigResponse>;
};

export function machineCalls(json: Json): MachineCalls {
  return {
    health: () => json<HealthResponse>("GET", "/health"),
    profiles: () => json<ProfilesResponse>("GET", "/profiles"),
    recommend: (body, signal) => json<RecommendResponse>("POST", "/recommend", body, signal),
    editors: () => json<EditorsResponse>("GET", "/editors"),
    doctor: (request) => json<DoctorResponse>("POST", "/doctor", request ?? {}),
    usage: () => json<UsageResponse>("GET", "/usage"),
    catalogRows: (profile) =>
      json<CatalogRowsResponse>("GET", `/catalog/rows?profile=${encodeURIComponent(profile)}`),
    catalog: () => json<CatalogResponse>("GET", "/catalog"),
    catalogUpdate: () => json<CatalogUpdateResponse>("POST", "/catalog/update"),
    config: () => json<ConfigResponse>("GET", "/config"),
    patchConfig: (body) => json<ConfigResponse>("PATCH", "/config", body),
  };
}
