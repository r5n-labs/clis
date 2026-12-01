import { stripVTControlCharacters } from "node:util";
import { Exit } from "@r5n/cli-core";
import { ValidationError } from "../../domain/validate";

export type ErrorDocument = {
  error: { _tag: string; message: string; hint?: string; exitCode: number; causes: string[] };
};

const FAILURE_EXIT_CODE = 1;
const USAGE_EXIT_CODE = 2;
const MAX_CAUSES = 4;
const ERROR_TAG = "Error";
const ARGUMENTS_HINT = "Call the tool with the arguments its inputSchema describes";

export function errorDocument(error: unknown): ErrorDocument {
  if (error instanceof ValidationError) {
    const message = `Invalid arguments: ${error.message}`;
    return { error: { _tag: "UsageError", causes: [], exitCode: USAGE_EXIT_CODE, hint: ARGUMENTS_HINT, message } };
  }
  if (!(error instanceof Error)) {
    return { error: { _tag: ERROR_TAG, causes: [], exitCode: FAILURE_EXIT_CODE, message: clean(String(error)) } };
  }
  const exit = error instanceof Exit;
  const hint = exit && typeof error.hint === "string" ? { hint: clean(error.hint) } : {};
  return {
    error: {
      _tag: exit ? error._tag : error.name || ERROR_TAG,
      causes: causesOf(error),
      exitCode: exit ? error.exitCode : FAILURE_EXIT_CODE,
      message: clean(error.message),
      ...hint,
    },
  };
}

function causesOf(error: Error): string[] {
  const causes: string[] = [];
  const seen = new Set<unknown>([error]);
  let cause: unknown = error.cause;
  while (cause !== undefined && !seen.has(cause) && causes.length < MAX_CAUSES) {
    seen.add(cause);
    causes.push(clean(cause instanceof Error ? cause.message : String(cause)));
    cause = cause instanceof Error ? cause.cause : undefined;
  }
  return causes;
}

function clean(text: string): string {
  return stripVTControlCharacters(text);
}
