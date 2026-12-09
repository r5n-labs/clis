import { existsSync, readFileSync, rmSync } from "node:fs";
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

export type Step = { kind: "select" | "multiselect" | "text" | "confirm"; message: string; answer: Answer };
export type RecordedOption = { value: string; label: string; hint: string | null; disabled: boolean };
export type Prompted = { type: "prompt"; kind: string; message: string; initial: unknown; options: RecordedOption[] };
export type Noted = { type: "note"; title: string; text: string };
export type Logged = { type: "log"; level: string; text: string };
export type Event = Prompted | Noted | Logged;
export type StepSession = TerminalResult & { events: Event[] };

export async function inTerminalSteps(
  repo: TestRepo,
  argv: readonly string[],
  steps: readonly Step[],
  options: { env?: Record<string, string>; cwd?: string } = {},
): Promise<StepSession> {
  const eventsFile = join(repo.parent, "events.json");
  rmSync(eventsFile, { force: true });
  const source = `
    import { writeFileSync } from "node:fs";
    import { mock } from "bun:test";
    const original = { ...await import(${JSON.stringify(PROMPTS_PATH)}) };
    const steps = ${JSON.stringify(steps)};
    const events = [];
    let next = 0;
    const save = () => writeFileSync(${JSON.stringify(eventsFile)}, JSON.stringify({ events, left: steps.length - next }));
    const answer = (kind) => async (params) => {
      const initial = params.initialValues ?? params.initialValue;
      const options = (params.options ?? []).map((option) => ({
        disabled: option.disabled === true,
        hint: option.hint ?? null,
        label: option.label ?? String(option.value),
        value: option.value,
      }));
      events.push({ initial: initial ?? null, kind, message: params.message, options, type: "prompt" });
      const step = steps[next++];
      if (step === undefined || step.kind !== kind || step.message !== params.message) {
        save();
        throw new Error("Unexpected prompt: " + kind + " " + JSON.stringify(params.message) + ", expected " + JSON.stringify(step ?? "no prompt"));
      }
      if (step.answer === ${JSON.stringify(CANCEL)}) return original.CANCEL_SYMBOL;
      return step.answer === ${JSON.stringify(INITIAL)} ? initial : step.answer;
    };
    const logged = (level) => (text) => events.push({ level, text, type: "log" });
    mock.module(${JSON.stringify(PROMPTS_PATH)}, () => ({
      ...original,
      confirm: answer("confirm"),
      log: { ...original.log, error: logged("error"), info: logged("info"), success: logged("success"), warn: logged("warn"), warning: logged("warn") },
      multiselect: answer("multiselect"),
      note: (text, title) => events.push({ text: text ?? "", title: title ?? "", type: "note" }),
      select: answer("select"),
      text: answer("text"),
    }));
    ${FAKE_TERMINAL}
    process.on("exit", save);
    process.argv = [process.execPath, "ari", ...${JSON.stringify(argv)}];
    await import(${JSON.stringify(CLI_ENTRY)});
  `;
  const child = Bun.spawn([process.execPath, "--eval", source], {
    cwd: options.cwd ?? repo.root,
    env: { ...cliEnv(repo), ...options.env },
    stderr: "pipe",
    stdin: "pipe",
    stdout: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (!existsSync(eventsFile)) throw new Error(`ari ${argv.join(" ")} exited ${exitCode} early: ${stderr}`);
  const recorded = JSON.parse(readFileSync(eventsFile, "utf8")) as { events: Event[]; left: number };
  if (stderr.includes("Unexpected prompt")) throw new Error(`${stderr}\nevents: ${JSON.stringify(recorded.events)}`);
  if (recorded.left > 0) throw new Error(`${recorded.left} scripted steps were never asked: ${stderr}`);
  return { events: recorded.events, exitCode, stderr, stdout };
}

export function prompts(session: StepSession, message?: string): Prompted[] {
  return session.events.filter(
    (event): event is Prompted => event.type === "prompt" && (message === undefined || event.message === message),
  );
}

export function notes(session: StepSession): Noted[] {
  return session.events.filter((event): event is Noted => event.type === "note");
}

export function values(prompt: Prompted | undefined): string[] {
  return (prompt?.options ?? []).map((option) => option.value);
}

export async function runWithTerminal(
  repo: TestRepo,
  argv: readonly string[],
  terminal: { stdin: boolean; stdout: boolean },
): Promise<TerminalResult> {
  const fakes = [
    terminal.stdin ? `Object.defineProperty(process.stdin, "isTTY", { value: true });` : "",
    terminal.stdout ? `Object.defineProperty(process.stdout, "isTTY", { value: true });` : "",
  ].join("\n");
  const source = `
    ${fakes}
    process.argv = [process.execPath, "ari", ...${JSON.stringify(argv)}];
    await import(${JSON.stringify(CLI_ENTRY)});
  `;
  const child = Bun.spawn([process.execPath, "--eval", source], {
    cwd: repo.root,
    env: cliEnv(repo),
    stderr: "pipe",
    stdin: "pipe",
    stdout: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, stderr, stdout };
}
