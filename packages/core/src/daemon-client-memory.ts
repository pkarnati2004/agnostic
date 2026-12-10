import type { Json } from "./daemon-transport.js";
import type { MemoryInitRequest, MemoryInitResponse } from "./memory-api.js";

export type MemoryCalls = {
  /** Creates or adopts the memory folder and records it as `memory.path` in config.yaml. */
  memoryInit(body: MemoryInitRequest): Promise<MemoryInitResponse>;
};

export function memoryCalls(json: Json): MemoryCalls {
  return {
    memoryInit: (body) => json<MemoryInitResponse>("POST", "/memory/init", body),
  };
}
