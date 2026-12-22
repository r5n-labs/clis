import type { CheckRun, GateVerification, TaskVerification, VerifyReport } from "../../src/services/verify";
import { type AriResult, ari } from "./cli";
import type { TestRepo } from "./git-repo";

export type VerifyOutput = { text: AriResult; lines: string[]; json: AriResult; report: VerifyReport };

export const PROGRESS_PREFIX = "ari verify: ";
export const NOISY_SCRIPT = "tools/noisy.sh";
export const SLOW_SCRIPT = "tools/slow.sh";
export const PRIVATE_SCRIPT = "tools/private.sh";
export const NOISY = `sh ${NOISY_SCRIPT}`;
export const SLOW = `sh ${SLOW_SCRIPT}`;
export const PASSING = "test -f src/app.txt";
export const INVARIANT = "test -d src";
export const CUT_LINE = "<line cut at the 8 KiB limit>";
export const HOME_PATH = "/Users/alice/projects/x";
export const SPLIT_TOKEN_MARK = "Q";

const ESCAPE_CODE_POINT = 0x1b;
const FULLWIDTH_LEFT_SQUARE_BRACKET = 0xff3b;
const TOKEN_BODY_LENGTH = 36;
const SPLIT_TOKEN_KEPT = 11;
const SPLIT_TOKEN_MARKS = 22;
const LEADING_FILLER = 100;
const TAIL_MAX_BYTES = 8192;
const LINE_BREAK = "\n";
const part = (...pieces: string[]): string => pieces.join("");
const TOKEN_HEAD = part("gh", "p_");
const TOKEN_BODY = "A".repeat(TOKEN_BODY_LENGTH);

export const ESC = String.fromCodePoint(ESCAPE_CODE_POINT);
export const INERT_BRACKET = String.fromCodePoint(FULLWIDTH_LEFT_SQUARE_BRACKET);
export const GITHUB_TOKEN = part(TOKEN_HEAD, TOKEN_BODY);
export const HOSTILE = `sh ${PRIVATE_SCRIPT} # ##[error]x${ESC}[31m`;

const COLOURED_LINES = `${LINE_BREAK}${ESC}[1m${GITHUB_TOKEN}${ESC}[0m${LINE_BREAK}${ESC}[2m${HOME_PATH}`;
const SPLIT_TOKEN_BODY = part(
  "A".repeat(TOKEN_BODY_LENGTH - SPLIT_TOKEN_MARKS),
  SPLIT_TOKEN_MARK.repeat(SPLIT_TOKEN_MARKS),
);
const TRAILING_FILLER = TAIL_MAX_BYTES - Buffer.byteLength(COLOURED_LINES) - SPLIT_TOKEN_KEPT;

export const PRIVATE_TEXT = [
  `printf '%s%s%s\\n' '${"x".repeat(LEADING_FILLER)}' '${TOKEN_HEAD}' '${SPLIT_TOKEN_BODY}${"y".repeat(TRAILING_FILLER)}'`,
  `printf '\\033[1m%s%s\\033[0m\\n' '${TOKEN_HEAD}' '${TOKEN_BODY}'`,
  `printf '\\033[2m%s\\n' '${HOME_PATH}'`,
  "test -f src/done.txt",
  "",
].join(LINE_BREAK);
export const PRIVATE_RUN: CheckRun = {
  command: HOSTILE,
  exitCode: 1,
  expect: "pass",
  name: "works",
  ok: false,
  outputTail: [CUT_LINE, "<redacted token>", "~/projects/x"].join(LINE_BREAK),
  timedOut: false,
};
export const NOISY_TEXT = [
  "echo 'first line'",
  `printf '%s%s\\n' '${TOKEN_HEAD}' '${TOKEN_BODY}'`,
  "printf '\\033[31mred\\n'",
  "echo '::error::boom'",
  "echo '##[error]boom'",
  "test -f src/done.txt",
  "",
].join(LINE_BREAK);
export const SLOW_TEXT = ["echo waiting", "test -f src/done.txt || sleep 30", ""].join(LINE_BREAK);
export const NOISY_TAIL = ["first line", "<redacted token>", `${ESC}[31mred`, "::error::boom", "##[error]boom"].join(
  LINE_BREAK,
);
export const NOISY_RUN: CheckRun = {
  command: NOISY,
  exitCode: 1,
  expect: "pass",
  name: "works",
  ok: false,
  outputTail: NOISY_TAIL,
  timedOut: false,
};

export async function verifyOutput(
  repo: TestRepo,
  argv: readonly string[],
  env: Record<string, string> = {},
): Promise<VerifyOutput> {
  const text = await ari(repo, ["verify", ...argv], { env });
  const json = await ari(repo, ["verify", ...argv, "--json"], { env });
  if (json.stdout.length === 0) throw new Error(`ari verify ${argv.join(" ")} printed nothing: ${json.stderr}`);
  return { json, lines: text.stdout.split(LINE_BREAK), report: JSON.parse(json.stdout) as VerifyReport, text };
}

export function progressLines(stderr: string): string[] {
  return stderr
    .split(LINE_BREAK)
    .filter((line) => line.startsWith(PROGRESS_PREFIX))
    .map((line) => line.slice(PROGRESS_PREFIX.length));
}

export function gatesOf(entry: TaskVerification, gate: GateVerification["gate"]): GateVerification[] {
  return entry.gates.filter((candidate) => candidate.gate === gate);
}

export function positionOf(lines: readonly string[], matches: (line: string) => boolean): number {
  const index = lines.findIndex(matches);
  if (index < 0) throw new Error(`No progress line matched among:\n${lines.join(LINE_BREAK)}`);
  return index;
}
