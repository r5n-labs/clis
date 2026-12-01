import { isAbsolute } from "node:path";
import { runProcess } from "../drivers/process";
import { ruleLines, tableLines } from "./macos-pf";

export type Pfctl = {
  anchorRules(anchor: string): Promise<string[]>;
  enable(): Promise<string>;
  enabled(): Promise<boolean>;
  load(anchor: string, file: string): Promise<void>;
  mainRules(): Promise<string[]>;
  release(token: string): Promise<void>;
  table(anchor: string, table: string): Promise<string[] | null>;
};

export type PfctlOptions = { binary?: string; timeoutMs?: number };

export class PfctlError extends Error {
  readonly _tag = "PfctlError";

  constructor(
    readonly args: readonly string[],
    readonly timedOut: boolean,
    detail: string,
  ) {
    super(`pfctl ${args.join(" ")} ${detail}`);
    this.name = "PfctlError";
  }
}

export const PFCTL_TOOL = "pfctl";
export const PFCTL_TIMEOUT_MS = 15_000;

const MS_PER_SECOND = 1000;
const OUTPUT_LIMIT_CHARS = 1024 * 1024;
const STDERR_TAIL_LINES = 5;
const TOKEN = /Token\s*:\s*(\d+)/;
const TOKEN_VALUE = /^\d+$/;
const ENABLED = /^Status:\s*Enabled\b/m;
const NO_TABLE = /Table does not exist/i;
const ANCHOR_NAME = /^com\.apple\/hydra(-[a-z0-9]+)?$/;
const TABLE_NAME = /^hydra_[a-z0-9_]+$/;
const HIDDEN_TOKEN = "<token>";
const NO_ANCHOR = /DIOCGETRULES: (Invalid argument|No such file or directory)|Anchor does not exist/i;

export function pfctl(options: PfctlOptions = {}): Pfctl {
  const binary = options.binary ?? PFCTL_TOOL;
  const timeoutMs = options.timeoutMs ?? PFCTL_TIMEOUT_MS;

  const inAnchor = (anchor: string): string => {
    if (ANCHOR_NAME.test(anchor)) return anchor;
    throw new PfctlError(["-a", anchor], false, "was refused: Hydra only touches its own anchors under com.apple/");
  };

  const inTable = (table: string): string => {
    if (TABLE_NAME.test(table)) return table;
    throw new PfctlError(["-t", table], false, "was refused: Hydra only reads its own hydra_ tables");
  };

  const fromFile = (file: string): string => {
    if (isAbsolute(file)) return file;
    throw new PfctlError(["-f", file], false, "was refused: Hydra loads anchors only from absolute paths");
  };

  const run = async (
    args: readonly string[],
    accept?: (stderr: string) => boolean,
    shown: readonly string[] = args,
  ) => {
    const result = await runProcess([binary, ...args], { maxOutputChars: OUTPUT_LIMIT_CHARS, timeoutMs }).catch(
      (error: unknown) => {
        throw new PfctlError(shown, false, `could not start (${error instanceof Error ? error.message : error})`);
      },
    );
    if (result.timedOut) {
      throw new PfctlError(shown, true, `did not answer within ${timeoutMs / MS_PER_SECOND} s and was stopped`);
    }
    if (result.exitCode !== 0 && !accept?.(result.stderr)) {
      throw new PfctlError(shown, false, `exited with code ${result.exitCode}: ${tail(result.stderr)}`);
    }
    return result;
  };

  return {
    anchorRules: async (anchor) => {
      const result = await run(["-a", inAnchor(anchor), "-s", "rules"], (stderr) => NO_ANCHOR.test(stderr));
      return result.exitCode === 0 ? ruleLines(result.stdout) : [];
    },
    enable: async () => {
      const result = await run(["-E"]);
      const token = TOKEN.exec(`${result.stdout}\n${result.stderr}`)?.[1];
      if (!token) throw new PfctlError(["-E"], false, "printed no enable reference token");
      return token;
    },
    enabled: async () => ENABLED.test((await run(["-s", "info"])).stdout),
    load: async (anchor, file) => {
      await run(["-a", inAnchor(anchor), "-f", fromFile(file)]);
    },
    mainRules: async () => ruleLines((await run(["-s", "rules"])).stdout),
    release: async (token) => {
      if (!TOKEN_VALUE.test(token)) throw new PfctlError(["-X"], false, "was given a token that is not a number");
      await run(["-X", token], undefined, ["-X", HIDDEN_TOKEN]);
    },
    table: async (anchor, table) => {
      const result = await run(["-a", inAnchor(anchor), "-t", inTable(table), "-T", "show"], (stderr) =>
        NO_TABLE.test(stderr),
      );
      return result.exitCode === 0 ? tableLines(result.stdout) : null;
    },
  };
}

function tail(stderr: string): string {
  const lines = ruleLines(stderr);
  return lines.length === 0 ? "(no output)" : lines.slice(-STDERR_TAIL_LINES).join("; ");
}
