import { join } from "node:path";
import { atTerminal, browsed, browserQueries, type Scripted, takeQuestions } from "./reference-browser";
import type { Act } from "./reference-guard";
import { importActs, importNames, ownEnvironment } from "./reference-import";
import { checkout, inputFile, loadSource, type Query } from "./reference-kit";
import { stepsQuery } from "./reference-memory";

type Asked = { flags: Record<string, unknown>; json: boolean; operands: string[] };
export type Described = { commands: unknown[]; options: { default?: unknown }[]; passthrough: boolean; path: string };
type Failure = Error & { _tag?: string; exitCode?: number; hint?: string };
type Surroundings = { env?: Record<string, string>; in?: string; tty?: boolean };
export type Told = { code: number; err: string; out: string };

const STATE = ".git/ari";
const KEPT = ["journal", "local", "locks", "sleep", "snapshots"].map((place) => `${STATE}/${place}`);
const PLACES = [".ari/designs", ".ari/knowledge", ".ari/tasks", "docs", ...KEPT];
const NO_FLAGS = {
  all: false,
  archive: false,
  browse: false,
  dryRun: false,
  force: false,
  ifDue: false,
  import: false,
  notes: false,
  restore: false,
  search: false,
  sleep: false,
  snapshot: false,
  snapshots: false,
  unarchive: false,
  undo: false,
};

function refusal(error: unknown): string {
  if (!(error instanceof Error)) throw error;
  const { exitCode, hint, _tag } = error as Failure;
  return `exit ${exitCode ?? "none"} ${_tag ?? error.name} ${JSON.stringify(error.message)} | ${JSON.stringify(hint ?? "")}`;
}

export async function told(run: () => Promise<number>): Promise<Told> {
  const [out, err]: [string[], string[]] = [[], []];
  const { stderr, stdout } = process;
  const [writeOut, writeErr] = [stdout.write, stderr.write];
  const words = (text: string | Uint8Array): string => (typeof text === "string" ? text : Buffer.from(text).toString());
  stdout.write = (text: string | Uint8Array) => out.push(words(text)) > 0;
  stderr.write = (text: string | Uint8Array) => err.push(words(text)) > 0;
  try {
    return { code: await run(), err: err.join(""), out: out.join("") };
  } finally {
    [stdout.write, stderr.write] = [writeOut, writeErr];
  }
}

/** The document of a command without the defaults of its options, which are all off. */
export function describedCommand(
  { commands, options, passthrough, path, ...shown }: Described,
  stableStringify: (value: unknown) => string,
): string {
  const isPlain = options.every((option) => option.default === undefined || option.default === false);
  if (passthrough || commands.length > 0 || !isPlain) throw new Error(`${path} has parts that the query leaves out`);
  const flags = options.map(({ default: _, ...option }) => option);
  return JSON.stringify(JSON.parse(stableStringify({ ...shown, options: flags })));
}

async function memoryCommandActs(root: string): Promise<Record<string, Act>> {
  const { defineCli } = await import(join(checkout, "packages/core/index.ts"));
  const { context, memory, note } = (await loadSource("commands/memory/index.ts")).memoryCommands;
  const cli = defineCli({ bin: "ari", commands: [note, context, memory], description: "x", name: "x", version: "0" });
  const surrounded = async <T>(asked: Surroundings, run: () => Promise<T>): Promise<T> => {
    const [environment, directory] = [process.env, process.cwd()];
    process.env = ownEnvironment(asked.env);
    process.chdir(join(root, asked.in ?? ""));
    try {
      return await run();
    } finally {
      process.chdir(directory);
      process.env = environment;
    }
  };
  return {
    ...(await importActs(root)),
    ari: (asked: Surroundings, ...argv: string[]) =>
      surrounded(asked, async () => {
        const run = () => told(() => cli.run(argv));
        const { code, err, out } = await (asked.tty ? atTerminal(run) : run());
        if (code === 0) return { code, err, out };
        if (!argv.includes("--json")) return { code, out };
        const { error } = JSON.parse(out);
        return { code, failure: { ...error, hint: error.hint ?? "" } };
      }),
    browse: (asked: Surroundings, script: Scripted[]) =>
      surrounded(asked, async () => {
        const { ran, seen } = await browsed(root, script, () => told(() => cli.run(["memory", "--browse"])));
        return { code: ran.code, out: ran.out, seen };
      }),
  };
}

/** `lines` without the git commands of the browser, which also counts the notes of the tasks in TypeScript. */
function withoutBrowserGit(lines: readonly string[]): string[] {
  let isBrowser = false;
  return lines.filter((line) => {
    if (line.startsWith("[")) isBrowser = line.startsWith('["browse"');
    return !(isBrowser && line.startsWith("git "));
  });
}

export const memoryCommandQueries: Record<string, Query> = {
  ...browserQueries,
  "memory-commands": async () => {
    await takeQuestions();
    const lines = await stepsQuery({ acts: memoryCommandActs, named: importNames, places: PLACES, sorted: true })();
    return withoutBrowserGit(lines.split("\n")).join("\n");
  },
  "memory-documents": async () => {
    const { describeCommand } = await import(join(checkout, "packages/core/src/cli/describe.ts"));
    const { stableStringify } = await loadSource("domain/json.ts");
    const { context, memory, note } = (await loadSource("commands/memory/index.ts")).memoryCommands;
    return [note, context, memory]
      .map((command) => describedCommand(describeCommand(command, command.name), stableStringify))
      .join("\n");
  },
  "memory-requests": async () => {
    const { memoryRequest } = await loadSource("commands/memory/memory-modes.ts");
    const { stableStringify } = await loadSource("domain/json.ts");
    const line = ({ flags, json, operands }: Asked): string => {
      try {
        const request = memoryRequest({ ...NO_FLAGS, ...flags }, operands, { json });
        return `ok ${JSON.stringify(JSON.parse(stableStringify(JSON.parse(JSON.stringify(request)))))}`;
      } catch (error) {
        return refusal(error);
      }
    };
    return (JSON.parse(inputFile(0)) as Asked[]).map(line).join("\n");
  },
};
