import type { RunBotRequest, RunBotResponse } from "./bot-api.js";
import type { Json } from "./daemon-transport.js";

export type BotCalls = {
  /** Starts one run of `<memory>/bots/<name>.md`; unattended unless `attach` is set. */
  runBot(name: string, body: RunBotRequest): Promise<RunBotResponse>;
};

export function botCalls(json: Json): BotCalls {
  return {
    runBot: (name, body) =>
      json<RunBotResponse>("POST", `/bots/${encodeURIComponent(name)}/run`, body),
  };
}
