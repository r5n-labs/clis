import { constants, lstatSync, type Stats } from "node:fs";
import { open } from "node:fs/promises";
import { errorCode } from "@r5n/cli-core";

const SECRET_MODE = 0o600;
const MODE_BITS = 0o777;
const OCTAL_RADIX = 8;
const MODE_DIGITS = 4;
const MAX_SECRET_BYTES = 4096;
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const TRAILING_NEWLINE = /\r?\n$/;
const LINE_BREAK = /[\r\n]/;

export const SECRET_FILE_HINT = "Keep it as a regular file owned by the user running Hydra, with mode 0600";

export class SecretFileError extends Error {
  readonly _tag = "SecretFileError";

  constructor(label: string, path: string, problem: string) {
    super(`The ${label} ${path} ${problem}`);
    this.name = "SecretFileError";
  }
}

export function secretFileProblem(path: string): string | undefined {
  try {
    return statsProblem(lstatSync(path));
  } catch (error) {
    return `cannot be read (${errorCode(error) ?? "unknown error"})`;
  }
}

export function fileStamp(path: string): string {
  try {
    const stats = lstatSync(path);
    return `${stats.dev}:${stats.ino}:${stats.size}:${stats.mtimeMs}`;
  } catch {
    return "missing";
  }
}

export async function readSecretFile(path: string, label: string): Promise<string> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(path, OPEN_FLAGS);
  } catch (error) {
    const code = errorCode(error);
    throw new SecretFileError(label, path, code === "ELOOP" ? "is a symbolic link" : `cannot be opened (${code})`);
  }

  try {
    const problem = statsProblem(await handle.stat());
    if (problem) throw new SecretFileError(label, path, problem);
    const buffer = Buffer.alloc(MAX_SECRET_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_SECRET_BYTES) {
      throw new SecretFileError(label, path, `is longer than ${MAX_SECRET_BYTES} bytes`);
    }
    const value = buffer.subarray(0, bytesRead).toString("utf8").replace(TRAILING_NEWLINE, "");
    if (value.trim().length === 0 || LINE_BREAK.test(value) || value !== value.trim()) {
      throw new SecretFileError(label, path, "must hold one line with no surrounding spaces");
    }
    return value;
  } finally {
    await handle.close();
  }
}

function statsProblem(stats: Stats): string | undefined {
  const uid = process.getuid?.();
  if (stats.isSymbolicLink()) return "is a symbolic link";
  if (!stats.isFile()) return "is not a regular file";
  if (uid === undefined) return "cannot be checked for its owner on this platform";
  if (stats.uid !== uid) return `is owned by uid ${stats.uid}, not by the user running Hydra (uid ${uid})`;
  const mode = stats.mode & MODE_BITS;
  if (mode !== SECRET_MODE) return `has mode ${mode.toString(OCTAL_RADIX).padStart(MODE_DIGITS, "0")}, not 0600`;
  return undefined;
}
