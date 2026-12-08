import { stripVTControlCharacters } from "node:util";
import { Cancel } from "../cancel";
import { Exit, FAILURE_EXIT_CODE, isExitCode, SUCCESS_EXIT_CODE } from "../exit";
import { log } from "../prompts";
import { formatJson, stderrOutput, writeStdout } from "../runtime";
import { failRunningSpinners } from "../spinner";
import { color } from "../util/color";
import { collectCauses, failureHint, failureMessage, textOf } from "../util/error-causes";
import { sanitise } from "../util/sanitise";

const ERROR_TAG = "Error";

export type ErrorDocument = { _tag: string; message: string; hint?: string; exitCode: number; causes: string[] };

export type FailureOptions = { json: boolean };

export function renderFailure(error: unknown, { json }: FailureOptions): number {
  failRunningSpinners();
  renderText(error);
  if (json) writeStdout(formatJson({ error: errorDocument(error) }));
  return exitCodeOf(error);
}

function errorDocument(error: unknown): ErrorDocument {
  const exitCode = exitCodeOf(error);
  const message = stripVTControlCharacters(failureMessage(error));
  if (!(error instanceof Error)) return { _tag: ERROR_TAG, message, exitCode, causes: [] };

  const hint = failureHint(error);
  return {
    _tag: tagOf(error),
    message,
    hint: hint === undefined ? undefined : stripVTControlCharacters(hint),
    exitCode,
    causes: collectCauses(error).map((cause) => stripVTControlCharacters(cause.message)),
  };
}

function exitCodeOf(error: unknown): number {
  if (error instanceof Cancel) return SUCCESS_EXIT_CODE;
  if (error instanceof Exit) return isExitCode(error.exitCode) ? error.exitCode : FAILURE_EXIT_CODE;
  return FAILURE_EXIT_CODE;
}

function tagOf(error: Error): string {
  const tag: unknown = Reflect.get(error, "_tag");
  return typeof tag === "string" ? tag : textOf(error.name);
}

function renderText(error: unknown): void {
  if (error instanceof Cancel) return;

  const output = stderrOutput();
  const message = sanitise(failureMessage(error));
  if (error instanceof Exit) {
    const hint = failureHint(error);
    log.warn(color.yellow(message), { output });
    if (hint) log.info(color.dim(sanitise(hint)), { output });
  } else {
    log.error(color.red(message), { output });
  }
  if (!(error instanceof Error)) return;

  for (const cause of collectCauses(error)) {
    log.info(color.dim(`caused by: ${sanitise(cause.message)}`), { output });
    if (cause.hint) log.info(color.dim(`  ${sanitise(cause.hint)}`), { output });
  }
}
