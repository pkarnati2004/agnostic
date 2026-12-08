import type {
  AddConnectionRequest,
  ConnectionResponse,
  ConnectionsResponse,
} from "./connection-api.js";
import type { Json } from "./daemon-transport.js";

export type ConnectionCalls = {
  /** `~/.agnostic/mcp.yaml` as the daemon reads it, with its path. */
  listConnections(): Promise<ConnectionsResponse>;
  addConnection(body: AddConnectionRequest): Promise<ConnectionResponse>;
  /** Answers with the connection as it was before it was removed. */
  removeConnection(name: string): Promise<ConnectionResponse>;
};

export function connectionCalls(json: Json): ConnectionCalls {
  return {
    listConnections: () => json<ConnectionsResponse>("GET", "/connections"),
    addConnection: (body) => json<ConnectionResponse>("POST", "/connections", body),
    removeConnection: (name) =>
      json<ConnectionResponse>("DELETE", `/connections/${encodeURIComponent(name)}`),
  };
}
