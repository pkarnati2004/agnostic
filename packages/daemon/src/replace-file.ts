import { randomBytes } from "node:crypto";
import { chmod, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

/**
 * Atomically replaces an existing file via a dot-prefixed temp file in the same directory,
 * preserving the original file's permissions so a crash never leaves a half-written file.
 */
export async function replaceFile(file: string, text: string): Promise<void> {
  const suffix = randomBytes(4).toString("hex");
  const temporary = join(dirname(file), `.${basename(file)}.${suffix}.tmp`);
  try {
    await writeFile(temporary, text, { encoding: "utf8", flag: "wx" });
    await chmod(temporary, (await stat(file)).mode);
    await rename(temporary, file);
  } catch (cause) {
    await rm(temporary, { force: true });
    throw cause;
  }
}
