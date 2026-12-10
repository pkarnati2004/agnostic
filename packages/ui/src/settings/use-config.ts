import type {
  Appearance,
  ConfigPatchRequest,
  ConfigResponse,
  MachineConfig,
  TerminalConfig,
} from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { DEFAULT_APPEARANCE, DEFAULT_TERMINAL_SIZE } from "@agnostic/core/browser";
import { useCallback, useEffect, useRef, useState } from "react";
import { asDaemonApiError } from "../api/error";
import type { AppearanceRoot } from "../styles/appearance-root";

export type ConfigState = {
  config: MachineConfig | null;
  /** The path of config.yaml, which the nav footer and the save line both print. */
  file: string | null;
  error: string | null;
  patch(body: ConfigPatchRequest): Promise<void>;
  /** Takes an answer read elsewhere, as after `POST /memory/init`, so every section draws it. */
  adopt(answer: ConfigResponse): void;
};

/**
 * config.yaml as the dialog sees it. The read happens when the dialog opens, so a file edited by
 * hand between two opens is the file the second one shows. A patch paints first and sends second:
 * a theme pick has to land before the round trip, and a refusal leaves what was painted on screen
 * with the daemon's message under the row that asked. `onConfig` fires for every answer, the open
 * read, each patch and each adopted one, so the page's own copy follows a change without a reload.
 */
export function useConfig(
  client: DaemonClient,
  root: AppearanceRoot,
  open: boolean,
  onConfig: (config: MachineConfig) => void,
): ConfigState {
  const [response, setResponse] = useState<ConfigResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The page passes a fresh closure each render; the read effect must not restart for that.
  const announce = useRef(onConfig);
  announce.current = onConfig;

  useEffect(() => {
    if (!open) {
      return;
    }
    let live = true;
    setError(null);
    client.config().then(
      (answer) => {
        if (live) {
          setResponse(answer);
          announce.current(answer.config);
        }
      },
      (cause: unknown) => {
        if (live) {
          setError(asDaemonApiError(cause).message);
        }
      },
    );
    return () => {
      live = false;
    };
  }, [client, open]);

  const patch = useCallback(
    async (body: ConfigPatchRequest) => {
      const current = response?.config ?? null;
      root.apply(appearanceOf(body, current));
      root.applyTerminal(terminalOf(body, current));
      setError(null);
      try {
        const answer = await client.patchConfig(body);
        setResponse(answer);
        announce.current(answer.config);
        root.apply(answer.config.appearance);
        root.applyTerminal(answer.config.terminal);
      } catch (cause: unknown) {
        setError(asDaemonApiError(cause).message);
      }
    },
    [client, root, response],
  );

  const adopt = useCallback((answer: ConfigResponse) => {
    setResponse(answer);
    announce.current(answer.config);
  }, []);

  return { config: response?.config ?? null, file: response?.file ?? null, error, patch, adopt };
}

/** What the page should be painted as the moment the click lands: the body over what is on file. */
function appearanceOf(body: ConfigPatchRequest, current: MachineConfig | null): Appearance {
  const base = current?.appearance ?? DEFAULT_APPEARANCE;
  return {
    theme: body.appearance?.theme ?? base.theme,
    mode: body.appearance?.mode ?? base.mode,
  };
}

function terminalOf(body: ConfigPatchRequest, current: MachineConfig | null): TerminalConfig {
  const base = current?.terminal ?? { font: null, size: DEFAULT_TERMINAL_SIZE };
  return {
    font: body.terminal?.font === undefined ? base.font : body.terminal.font,
    size: body.terminal?.size ?? base.size,
  };
}
