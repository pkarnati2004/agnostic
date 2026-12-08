import { CoreError, type CoreErrorOptions } from "@agnostic/core";

/** What a tool decides before it asks the daemon anything: a task it was not given, mostly. */
export class McpError extends CoreError {
  constructor(message: string, opts: CoreErrorOptions) {
    super(message, opts);
    this.name = "McpError";
  }
}
