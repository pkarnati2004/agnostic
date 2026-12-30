import type { Json } from "./daemon-transport.js";
import type {
  MemoryFileResponse,
  MemoryFilesResponse,
  MemoryFileWriteResponse,
  MemoryInitRequest,
  MemoryInitResponse,
  MoveMemoryFileRequest,
  WriteMemoryFileRequest,
} from "./memory-api.js";

export type MemoryCalls = {
  /** Creates or adopts the memory folder and records it as `memory.path` in config.yaml. */
  memoryInit(body: MemoryInitRequest): Promise<MemoryInitResponse>;
  /** Every Markdown file in the folder, without its text. */
  memoryFiles(): Promise<MemoryFilesResponse>;
  /** One file's text; `path` is relative to the folder's root. */
  memoryFile(path: string): Promise<MemoryFileResponse>;
  /** Overwrites an existing Markdown file if its `modifiedAt` still matches. */
  writeMemoryFile(body: WriteMemoryFileRequest): Promise<MemoryFileWriteResponse>;
  /** Moves an existing Markdown file to a new path without overwriting. */
  moveMemoryFile(body: MoveMemoryFileRequest): Promise<MemoryFileWriteResponse>;
};

export function memoryCalls(json: Json): MemoryCalls {
  return {
    memoryInit: (body) => json<MemoryInitResponse>("POST", "/memory/init", body),
    memoryFiles: () => json<MemoryFilesResponse>("GET", "/memory/files"),
    memoryFile: (path) =>
      json<MemoryFileResponse>("GET", `/memory/file?path=${encodeURIComponent(path)}`),
    writeMemoryFile: (body) => json<MemoryFileWriteResponse>("PUT", "/memory/file", body),
    moveMemoryFile: (body) => json<MemoryFileWriteResponse>("POST", "/memory/move", body),
  };
}
