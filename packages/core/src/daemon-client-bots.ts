import type {
  AddBotRequest,
  BotEditRequest,
  BotResponse,
  BotsResponse,
  RunBotRequest,
  RunBotResponse,
} from "./bot-api.js";
import type { Json } from "./daemon-transport.js";

export type BotCalls = {
  /** Every `<memory>/bots/*.md`; a file that does not parse is a row with `problem` set. */
  listBots(): Promise<BotsResponse>;
  /** Writes `<memory>/bots/<name>.md` from `text`, or from the template when there is none. */
  addBot(body: AddBotRequest): Promise<BotResponse>;
  getBot(name: string): Promise<BotResponse>;
  /** Rewrites `<memory>/bots/<name>.md` from the fields; the bot has to exist. */
  editBot(name: string, body: BotEditRequest): Promise<BotResponse>;
  /** Deletes the file and answers the bot it held. */
  removeBot(name: string): Promise<BotResponse>;
  /** Starts one run of `<memory>/bots/<name>.md`; unattended unless `attach` is set. */
  runBot(name: string, body: RunBotRequest): Promise<RunBotResponse>;
};

export function botCalls(json: Json): BotCalls {
  const path = (name: string): string => `/bots/${encodeURIComponent(name)}`;
  return {
    listBots: () => json<BotsResponse>("GET", "/bots"),
    addBot: (body) => json<BotResponse>("POST", "/bots", body),
    getBot: (name) => json<BotResponse>("GET", path(name)),
    editBot: (name, body) => json<BotResponse>("PUT", path(name), body),
    removeBot: (name) => json<BotResponse>("DELETE", path(name)),
    runBot: (name, body) => json<RunBotResponse>("POST", `${path(name)}/run`, body),
  };
}
