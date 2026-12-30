import { randomBytes } from "node:crypto";
import { chmod, mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SecretNameSchema } from "@agnostic/core";
import type { Logger } from "./log.js";
import type { SecretStore } from "./secret-store.js";

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

/**
 * Plaintext 0600 files under a 0700 directory: the default on Linux and the fallback when a user
 * sets `secrets: { store: file }`. Written via temp file + rename so a crash never truncates a key.
 */
export function fileStore(dir: string, log: Logger): SecretStore {
  return {
    kind: "file",
    async get(name) {
      const target = join(dir, name);
      try {
        const info = await stat(target);
        if ((info.mode & 0o077) !== 0) {
          log.warn("secret file permissions are wider than 0600", { file: target });
        }
        return await readFile(target, "utf8");
      } catch (cause) {
        if (isEnoent(cause)) {
          return null;
        }
        throw cause;
      }
    },
    async set(name, value) {
      await mkdir(dir, { recursive: true, mode: DIR_MODE });
      await chmod(dir, DIR_MODE);
      const temp = join(dir, `.${name}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
      await writeFile(temp, value, { encoding: "utf8", mode: FILE_MODE });
      await chmod(temp, FILE_MODE);
      await rename(temp, join(dir, name));
    },
    async remove(name) {
      try {
        await unlink(join(dir, name));
        return true;
      } catch (cause) {
        if (isEnoent(cause)) {
          return false;
        }
        throw cause;
      }
    },
    async list() {
      try {
        const entries = await readdir(dir);
        return entries.filter((entry) => SecretNameSchema.safeParse(entry).success).sort();
      } catch (cause) {
        if (isEnoent(cause)) {
          return [];
        }
        throw cause;
      }
    },
  };
}

function isEnoent(cause: unknown): boolean {
  return cause instanceof Error && "code" in cause && cause.code === "ENOENT";
}
