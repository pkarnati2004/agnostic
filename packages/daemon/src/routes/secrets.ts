import {
  isReservedSecretName,
  isValidSecretValue,
  SecretNameSchema,
  type SecretResponse,
  SetSecretRequestSchema,
} from "@agnostic/core";
import { Hono } from "hono";
import type { DaemonContext } from "../app.js";
import { requestBody } from "../request-body.js";
import { secretRows } from "../secret-rows.js";
import { SecretError } from "../secret-store.js";

const VALUE_INVALID = "secret value must be a single non-empty line up to 8192 bytes";
const VALUE_HINT = "Pipe a single line without newlines into `agn secret set <NAME>`.";

/**
 * The one route that accepts a secret value inbound (`PUT /secrets/:name`): loopback + main token
 * only, never logged, never echoed, never returned on any read route.
 */
export function secretRoutes(ctx: DaemonContext): Hono {
  return new Hono()
    .get("/secrets", async (c) => c.json(await secretRows(ctx)))
    .put("/secrets/:name", async (c) => {
      const name = checkedName(c.req.param("name"));
      const parsed = SetSecretRequestSchema.safeParse(await requestBody(c.req.raw));
      if (!parsed.success || !isValidSecretValue(parsed.data.value)) {
        // Fixed wording: never pass the body through requestInvalid, which can quote input.
        throw new SecretError(VALUE_INVALID, { code: "secret-value-invalid", hint: VALUE_HINT });
      }
      const store = await ctx.secretStore();
      await store.set(name, parsed.data.value);
      const body: SecretResponse = { name, store: store.kind };
      return c.json(body);
    })
    .delete("/secrets/:name", async (c) => {
      const name = checkedName(c.req.param("name"));
      const store = await ctx.secretStore();
      const removed = await store.remove(name);
      if (!removed) {
        throw new SecretError(`no secret named ${name} in the store`, {
          code: "secret-not-found",
          hint: "Run `agn secret list` to see the secrets.",
        });
      }
      const body: SecretResponse = { name, store: store.kind };
      return c.json(body);
    });
}

function checkedName(name: string): string {
  if (!SecretNameSchema.safeParse(name).success) {
    throw new SecretError(`"${name}" is not a valid secret name`, {
      code: "secret-name-invalid",
      hint: "Use letters, digits and underscores, starting with a letter or underscore.",
    });
  }
  if (isReservedSecretName(name)) {
    throw new SecretError(`${name} is reserved and cannot be stored as a secret`, {
      code: "secret-name-reserved",
      hint: "Pick another name; shell, tmux and agn variables cannot be overridden.",
    });
  }
  return name;
}
