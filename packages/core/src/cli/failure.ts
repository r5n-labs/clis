import { stripVTControlCharacters } from "node:util";
import { Cancel } from "../cancel";
import { Exit, FAILURE_EXIT_CODE, isExitCode, SUCCESS_EXIT_CODE } from "../exit";
import { log } from "../prompts";
import { formatJson, stderrOutput, writeStdout } from "../runtime";
import { failRunningSpinners } from "../spinner";
import { color } from "../util/color";
import { collectCauses, failureHint, failureMessage, textOf } from "../util/error-causes";

const ERROR_TAG = "Error";
const ESCAPE = 0x1b;
const SGR_SEQUENCE = new RegExp(`${String.fromCharCode(ESCAPE)}\\[[\\d;]*m`, "g");
const TAB = 0x09;
const LINE_FEED = 0x0a;
const LAST_C0_CONTROL = 0x1f;
const FIRST_DELETE_OR_C1_CONTROL = 0x7f;
const LAST_C1_CONTROL = 0x9f;
const HEX_RADIX = 16;
const ESCAPE_DIGITS = 4;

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

function sanitise(text: string): string {
  return Array.from(text.replace(SGR_SEQUENCE, ""), (character) => {
    const code = character.charCodeAt(0);
    const control =
      (code <= LAST_C0_CONTROL && code !== TAB && code !== LINE_FEED) ||
      (code >= FIRST_DELETE_OR_C1_CONTROL && code <= LAST_C1_CONTROL);
    return control ? `\\u${code.toString(HEX_RADIX).padStart(ESCAPE_DIGITS, "0")}` : character;
  }).join("");
}
