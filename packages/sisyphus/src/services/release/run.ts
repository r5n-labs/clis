import { Exit } from "@r5n/cli-core";

export async function runInContext<T>(fn: () => Promise<T>, context: string): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const detail = getErrorDetail(error);
    const message = detail ? `${context}: ${detail}` : context;
    if (error instanceof Exit) {
      throw new Exit(message, error.hint, error.exitCode, { cause: error, tag: error._tag });
    }
    throw new Error(message, { cause: error });
  }
}

export function getErrorDetail(error: unknown): string {
  const stderr = getStderr(error);
  if (stderr) return stderr;
  return error instanceof Error ? error.message : String(error);
}

function getStderr(error: unknown): string | undefined {
  if (error && typeof error === "object" && "stderr" in error) {
    const stderr = error.stderr;
    if (stderr instanceof Buffer) return stderr.toString().trim();
    if (typeof stderr === "string") return stderr.trim();
  }
  return undefined;
}
