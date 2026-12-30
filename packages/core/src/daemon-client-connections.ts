import type {
  AddConnectionRequest,
  ConnectionResponse,
  ConnectionsResponse,
} from "./connection-api.js";
import type { Json } from "./daemon-transport.js";
import type { SecretResponse, SecretsResponse } from "./secret.js";

export type ConnectionCalls = {
  /** `~/.agnostic/mcp.yaml` as the daemon reads it, with its path. */
  listConnections(): Promise<ConnectionsResponse>;
  addConnection(body: AddConnectionRequest): Promise<ConnectionResponse>;
  /** Answers with the connection as it was before it was removed. */
  removeConnection(name: string): Promise<ConnectionResponse>;
  /** Secret names, presence and store kind; values never leave the daemon. */
  listSecrets(): Promise<SecretsResponse>;
  setSecret(name: string, value: string): Promise<SecretResponse>;
  removeSecret(name: string): Promise<SecretResponse>;
};

export function connectionCalls(json: Json): ConnectionCalls {
  return {
    listConnections: () => json<ConnectionsResponse>("GET", "/connections"),
    addConnection: (body) => json<ConnectionResponse>("POST", "/connections", body),
    removeConnection: (name) =>
      json<ConnectionResponse>("DELETE", `/connections/${encodeURIComponent(name)}`),
    listSecrets: () => json<SecretsResponse>("GET", "/secrets"),
    setSecret: (name, value) =>
      json<SecretResponse>("PUT", `/secrets/${encodeURIComponent(name)}`, { value }),
    removeSecret: (name) => json<SecretResponse>("DELETE", `/secrets/${encodeURIComponent(name)}`),
  };
}
