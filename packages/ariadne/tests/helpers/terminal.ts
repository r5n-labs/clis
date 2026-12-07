import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { CLI_ENTRY, cliEnv } from "./cli";
import type { TestRepo } from "./git-repo";

export type Shown = { kind: string; message: string; initial: unknown };
export type TerminalSession = { exitCode: number; stdout: string; stderr: string; shown: Shown[] };
export type Answer = string | boolean | readonly string[];
export type TerminalResult = { exitCode: number; stdout: string; stderr: string };
export type TerminalProcess = { child: Bun.Subprocess<"pipe", "pipe", "pipe">; finished: Promise<TerminalResult> };

export const CANCEL = "<cancel>";
export const INITIAL = "<initial>";

const PACKAGE_ROOT = resolve(import.meta.dir, "../..");
const PROMPTS_PATH = Bun.resolveSync("@clack/prompts", PACKAGE_ROOT);
const FAKE_TERMINAL = `
  Object.defineProperty(process.stdin, "isTTY", { value: true });
  Object.defineProperty(process.stdout, "isTTY", { value: true });
`;

export function spawnInTerminal(
  repo: TestRepo,
  argv: readonly string[],
  env: Record<string, string> = {},
  cwd: string = repo.root,
): TerminalProcess {
  const source = `
    ${FAKE_TERMINAL}
    process.argv = [process.execPath, "ari", ...${JSON.stringify(argv)}];
    await import(${JSON.stringify(CLI_ENTRY)});
  `;
  const child = Bun.spawn([process.execPath, "--eval", source], {
    cwd,
    env: { ...cliEnv(repo), ...env },
    stderr: "pipe",
    stdin: "pipe",
    stdout: "pipe",
  });
  const finished = Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]).then(([stdout, stderr, exitCode]) => ({ exitCode, stderr, stdout }));
  return { child, finished };
}

export function runInTerminal(
  repo: TestRepo,
  argv: readonly string[],
  env: Record<string, string> = {},
  cwd: string = repo.root,
): Promise<TerminalResult> {
  return spawnInTerminal(repo, argv, env, cwd).finished;
}

export async function inTerminal(
  repo: TestRepo,
  argv: readonly string[],
  script: Record<string, Answer>,
  env: Record<string, string> = {},
): Promise<TerminalSession> {
  const shownFile = join(repo.parent, "shown.json");
  const source = `
    import { writeFileSync } from "node:fs";
    import { mock } from "bun:test";
    const original = { ...await import(${JSON.stringify(PROMPTS_PATH)}) };
    const script = ${JSON.stringify(script)};
    const shown = [];
    const answer = (kind) => async (params) => {
      const initial = params.initialValues ?? params.initialValue;
      shown.push({ initial: initial ?? null, kind, message: params.message });
      const value = script[params.message];
      if (value === undefined) throw new Error("Unscripted prompt: " + params.message);
      if (value === ${JSON.stringify(CANCEL)}) return original.CANCEL_SYMBOL;
      return value === ${JSON.stringify(INITIAL)} ? initial : value;
    };
    mock.module(${JSON.stringify(PROMPTS_PATH)}, () => ({
      ...original,
      confirm: answer("confirm"),
      multiselect: answer("multiselect"),
      select: answer("select"),
      text: answer("text"),
    }));
    ${FAKE_TERMINAL}
    process.on("exit", () => writeFileSync(${JSON.stringify(shownFile)}, JSON.stringify(shown)));
    process.argv = [process.execPath, "ari", ...${JSON.stringify(argv)}];
    await import(${JSON.stringify(CLI_ENTRY)});
  `;
  const child = Bun.spawn([process.execPath, "--eval", source], {
    cwd: repo.root,
    env: { ...cliEnv(repo), ...env },
    stderr: "pipe",
    stdin: "pipe",
    stdout: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (!existsSync(shownFile)) throw new Error(`ari ${argv.join(" ")} exited ${exitCode} early: ${stderr}`);
  if (stderr.includes("Unscripted prompt")) throw new Error(stderr);
  return { exitCode, shown: JSON.parse(readFileSync(shownFile, "utf8")) as Shown[], stderr, stdout };
}
