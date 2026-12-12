import { z } from "zod";
import type { BotDefinition } from "./bot-file.js";
import { BotNameSchema, BotProfileSchema } from "./bot-file.js";
import type { AttachInfo } from "./executor.js";
import { IdSchema } from "./id.js";
import { LimitsSchema, PermissionModeSchema } from "./limits.js";
import { ServerNameSchema } from "./mcp-config.js";
import type { Task } from "./task.js";

/** A bot as `GET /bots` lists it; a file that does not parse is a row with `problem` set. */
export type BotRow = BotDefinition & {
  problem: string | null;
  unknownConnections: string[];
  openRuns: number;
};

export type BotsResponse = { bots: BotRow[]; folder: string };

export type BotResponse = { bot: BotRow };

/**
 * A bot's settings as fields; the daemon writes the file from them, so the page never writes YAML.
 * An absent field takes the default the template shows.
 */
export const BotEditRequestSchema = z.strictObject({
  profile: BotProfileSchema.optional(),
  connections: z.array(ServerNameSchema).optional(),
  limits: LimitsSchema.partial().optional(),
  instructions: z.string().min(1),
});
export type BotEditRequest = z.infer<typeof BotEditRequestSchema>;

/** `text` is the file as written, `edit` the fields to compose it from; neither writes `BOT_TEMPLATE`. */
export const AddBotRequestSchema = z
  .strictObject({
    name: BotNameSchema,
    text: z.string().optional(),
    edit: BotEditRequestSchema.optional(),
  })
  .refine((body) => body.text === undefined || body.edit === undefined, {
    message: "text and edit cannot both be given",
  });
export type AddBotRequest = z.infer<typeof AddBotRequestSchema>;

/** Each field may only narrow what the bot's limits allow; the daemon refuses a widening. */
export const RunBotRequestSchema = z.strictObject({
  prompt: z.string().min(1).optional(),
  repo: IdSchema.optional(),
  attach: z.boolean().optional(),
  permissionMode: PermissionModeSchema.optional(),
  ignoreBudget: z.boolean().optional(),
  skipTests: z.boolean().optional(),
});
export type RunBotRequest = z.infer<typeof RunBotRequestSchema>;

/** `attach` is set for `--attach` runs only. */
export type RunBotResponse = { task: Task; attach: AttachInfo | null };

/** `<runs>/<task>/run.json`, written by the runner at start and at end. */
export type RunRecord = {
  taskId: string;
  bot: string;
  status: "running" | "done" | "waiting" | "failed" | "stopped";
  needed: string[];
  /**
   * `exit` a non-zero exit code, `error` a result the harness itself marked as an error (it may
   * still exit 0), `no-result` output agn could not read.
   */
  failure: "exit" | "error" | "timeout" | "no-result" | null;
  exitCode: number | null;
  sessionId: string | null;
  startedAt: string;
  endedAt: string | null;
};

export const RunRecordSchema: z.ZodType<RunRecord> = z.strictObject({
  taskId: IdSchema,
  bot: BotNameSchema,
  status: z.enum(["running", "done", "waiting", "failed", "stopped"]),
  needed: z.array(z.string()),
  failure: z.enum(["exit", "error", "timeout", "no-result"]).nullable(),
  exitCode: z.number().int().nullable(),
  sessionId: z.string().min(1).nullable(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
});
