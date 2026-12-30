import type {
  AddClientRequest,
  AddClientResponse,
  ClientListResponse,
  ClientResponse,
} from "./client.js";
import type { Json } from "./daemon-transport.js";
import type { RemoteResponse } from "./remote-api.js";

export type ClientCalls = {
  listClients(): Promise<ClientListResponse>;
  addClient(body: AddClientRequest): Promise<AddClientResponse>;
  revokeClient(name: string): Promise<ClientResponse>;
};

export type RemoteCalls = {
  remote(): Promise<RemoteResponse>;
  enableRemote(): Promise<RemoteResponse>;
  disableRemote(): Promise<RemoteResponse>;
};

export function clientCalls(json: Json): ClientCalls {
  return {
    listClients: () => json<ClientListResponse>("GET", "/clients"),
    addClient: (body) => json<AddClientResponse>("POST", "/clients", body),
    revokeClient: (name) =>
      json<ClientResponse>("POST", `/clients/${encodeURIComponent(name)}/revoke`),
  };
}

export function remoteCalls(json: Json): RemoteCalls {
  return {
    remote: () => json<RemoteResponse>("GET", "/remote"),
    enableRemote: () => json<RemoteResponse>("POST", "/remote/enable"),
    disableRemote: () => json<RemoteResponse>("POST", "/remote/disable"),
  };
}
