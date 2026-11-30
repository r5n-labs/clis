import { color, Exit } from "@r5n/cli-core";

export type RunnerFailure = { _tag: string; hint?: string; id: string; message: string };

export function runnerFailure(id: string, error: unknown): RunnerFailure {
  if (!(error instanceof Exit)) throw error;
  return { _tag: error._tag, id, message: error.message, ...(error.hint ? { hint: error.hint } : {}) };
}

export function failureLine({ id, message }: RunnerFailure): string {
  return `${color.red("✗")} ${id} ${color.dim(message)}`;
}

export function batchFailure(summary: string, failures: readonly RunnerFailure[], tag: string): Exit {
  const hints = [...new Set(failures.flatMap((failure) => (failure.hint ? [failure.hint] : [])))];
  return new Exit(
    `${summary}: ${failures.map((failure) => failure.id).join(", ")}`,
    [...failures.map((failure) => failure.message), ...hints].join("\n"),
    undefined,
    { tag },
  );
}
