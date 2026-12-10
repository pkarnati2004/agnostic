import { type ServerType, serve } from "@hono/node-server";
import type { Hono } from "hono";
import type { UpgradeHandler } from "./terminal-socket.js";

// Not part of the package's exports: the http server a test daemon listens on when it must.

/** A real loopback listener, for the tests that need frames on the wire and not just a Response. */
export function listener(app: Hono, upgrade: UpgradeHandler, onPort: (port: number) => void) {
  let server: ServerType | null = null;
  return {
    start: (): Promise<string> =>
      new Promise((ready) => {
        server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, (address) => {
          onPort(address.port);
          ready(`http://127.0.0.1:${address.port}`);
        });
        server.on("upgrade", upgrade);
      }),
    stop: async (): Promise<void> => {
      if (server === null) {
        return;
      }
      if ("closeAllConnections" in server) {
        server.closeAllConnections();
      }
      await new Promise<void>((done) => server?.close(() => done()));
    },
  };
}
