import { Cancel } from "../cancel";
import { Exit, FAILURE_EXIT_CODE, SUCCESS_EXIT_CODE } from "../exit";
import { log } from "../prompts";
import { formatJson, stderrOutput, writeStdout } from "../runtime";
import { color } from "../util/color";
import { collectCauses } from "../util/error-causes";

const ERROR_TAG = "Error";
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
  renderText(error);
  if (json) writeStdout(formatJson({ error: errorDocument(error) }));
  return exitCodeOf(error);
}

function errorDocument(error: unknown): ErrorDocument {
  const exitCode = exitCodeOf(error);
  if (!(error instanceof Error)) return { _tag: ERROR_TAG, message: String(error), exitCode, causes: [] };

  return {
    _tag: tagOf(error),
    message: error.message,
    hint: error instanceof Exit ? error.hint : undefined,
    exitCode,
    causes: collectCauses(error).map((cause) => cause.message),
  };
}

function exitCodeOf(error: unknown): number {
  if (error instanceof Cancel) return SUCCESS_EXIT_CODE;
  if (error instanceof Exit) return error.exitCode;
  return FAILURE_EXIT_CODE;
}

function tagOf(error: Error): string {
  const tag: unknown = Reflect.get(error, "_tag");
  return typeof tag === "string" ? tag : error.name;
}

function renderText(error: unknown): void {
  if (error instanceof Cancel) return;

  const output = stderrOutput();
  if (error instanceof Exit) {
    log.warn(color.yellow(sanitise(error.message)), { output });
    if (error.hint) log.info(color.dim(sanitise(error.hint)), { output });
  } else {
    log.error(color.red(sanitise(error instanceof Error ? error.message : String(error))), { output });
  }
  if (!(error instanceof Error)) return;

  for (const cause of collectCauses(error)) {
    log.info(color.dim(`caused by: ${sanitise(cause.message)}`), { output });
    if (cause.hint) log.info(color.dim(`  ${sanitise(cause.hint)}`), { output });
  }
}

function sanitise(text: string): string {
  return Array.from(text, (character) => {
    const code = character.charCodeAt(0);
    const control =
      (code <= LAST_C0_CONTROL && code !== TAB && code !== LINE_FEED) ||
      (code >= FIRST_DELETE_OR_C1_CONTROL && code <= LAST_C1_CONTROL);
    return control ? `\\u${code.toString(HEX_RADIX).padStart(ESCAPE_DIGITS, "0")}` : character;
  }).join("");
}
