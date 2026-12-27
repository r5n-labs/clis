import fs from "node:fs";
import { dirname, join } from "node:path";
import { requireOwnHome } from "./own-home";
import type { Act } from "./reference-guard";
import { inputFile, inputLines, inputs, loadSource, outcome, type Query } from "./reference-kit";
import { StandingDate, standAt } from "./reference-memory";

type Json = Record<string, unknown>;
type Mark = { history: number; lastFailureAt: string | null };
type Settled = { durationMs: number };
type RunRequest = Json & { failsAt?: string; hooks?: boolean };
type ViewStory = { attempts: number; before: Mark; record: Json; stage: string | null };
type RouteStory = { agent?: string; config: Json };
type Refusal = Error & { _tag?: string; hint?: string };
type Timeless = (text: string) => string;

const RUN_FILES = ".git/ari/run";
const TURN_FILES = join(RUN_FILES, "turns");
const PROCESS_MEMBERS = new Set(["durationMs", "pgid", "pid", "start"]);
const PROMPT_LOG = "prompts.log";
const PROMPT_END = "\n=== turn ===\n";
const STAGE_LINE = "\n\nCurrent stage: ";
const NO_STAGE = `${STAGE_LINE}none.`;
const RUN_RULES = "\n\nThis run is unattended: ";
const DIGEST_SHOWN = 12;
const FAILED = 1;

function runFiles(root: string, place = RUN_FILES): string[] {
  const directory = join(root, place);
  if (!fs.existsSync(directory)) return [];
  const names = fs.readdirSync(directory, { recursive: true }) as string[];
  return names.filter((name) => fs.statSync(join(directory, name)).isFile()).sort();
}

const turnLines = (root: string): string[] =>
  runFiles(root, TURN_FILES)
    .flatMap((name) =>
      fs
        .readFileSync(join(root, TURN_FILES, name), "utf8")
        .split("\n")
        .filter(Boolean),
    )
    .map((line) => JSON.stringify(JSON.parse(line), (key, value) => (PROCESS_MEMBERS.has(key) ? undefined : value)));

function promptsGiven(root: string): string[] {
  const log = join(dirname(root), PROMPT_LOG);
  return fs.existsSync(log) ? fs.readFileSync(log, "utf8").split(PROMPT_END).slice(0, -1) : [];
}

async function takePrompts(root: string, timeless: Timeless): Promise<string[][]> {
  const { sha256Hex } = await loadSource("domain/hash.ts");
  const prompts = promptsGiven(root).map((text) =>
    timeless(text).replaceAll(root, "<root>").replaceAll(dirname(root), "<dir>"),
  );
  fs.rmSync(join(dirname(root), PROMPT_LOG), { force: true });
  return prompts.map((text) => [
    sha256Hex(text).slice(0, DIGEST_SHOWN),
    text.slice(text.indexOf(STAGE_LINE), text.indexOf(RUN_RULES)).trim(),
  ]);
}

function notedHooks(root: string, failsAt: string | undefined, noted: string[]): Json {
  const note = (name: string, text: string) => {
    noted.push(text);
    if (failsAt === name) throw new Error(`The note at ${name} cannot be written`);
  };
  return {
    onExit: () => note("exit", "exit"),
    onSettled: (settled: boolean) => note("settled", `settled ${settled}`),
    onSpawn: (group: { pgid: number; pid: number }, { history, lastFailureAt }: Mark) => {
      const own = group.pid === group.pgid ? "own group" : "group of another";
      note("spawn", `spawn ${own} ${history} ${lastFailureAt} after ${promptsGiven(root).length} prompts`);
    },
  };
}

async function heard<T>(said: string[], run: () => Promise<T>): Promise<T> {
  const write = process.stderr.write;
  process.stderr.write = (text: string | Uint8Array) =>
    said.push(typeof text === "string" ? text : Buffer.from(text).toString("utf8")) > 0;
  try {
    return await run();
  } finally {
    process.stderr.write = write;
  }
}

async function told(run: () => Promise<unknown>): Promise<string> {
  try {
    return JSON.stringify(await run());
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const { _tag, hint, message } = error as Refusal;
    return `refused ${_tag ?? "Error"} ${message} | ${hint ?? ""}`;
  }
}

export async function loopActs(root: string, timeless: Timeless): Promise<Record<string, Act>> {
  const documents = await loadSource("services/documents.ts");
  const loop = await loadSource("services/run-loop.ts");
  const { runPrompt } = await loadSource("services/run-prompt.ts");
  return {
    doneDocument: async () => {
      const { data, failed, question, warnings } = await documents.doneDocument(root);
      return [failed, question, warnings ?? [], JSON.stringify(data)];
    },
    finishStage: async (task, successOnly) => {
      const { task: own, ...finished } = await loop.finishStage(root, { successOnly, task: task ?? undefined });
      return { ...finished, gates: finished.gates.length, task: own.record.status };
    },
    runAgent: async ({ failsAt, hooks = true, ...options }: RunRequest) => {
      const [said, noted, before] = [[] as string[], [] as string[], turnLines(root)];
      const given = hooks ? { ...options, hooks: notedHooks(root, failsAt, noted) } : options;
      const settled = (one: Settled) => ({ ...one, durationMs: 0 });
      const report = await heard(said, () =>
        told(async () => {
          const own = await loop.runAgent(root, { output: "stderr", ...given });
          return { ...own, settles: own.settles.map(settled), turns: own.turns.map(settled) };
        }),
      );
      const turns = turnLines(root).filter((line) => !before.includes(line));
      return { hooks: noted, prompts: await takePrompts(root, timeless), report, said: said.join(""), turns };
    },
    runFiles: () => runFiles(root),
    runPrompt: (id, lead) => runPrompt(root, id, lead),
    vars: (more: Record<string, string>) => {
      Object.assign(process.env, more);
    },
  };
}

async function standInAri(): Promise<string> {
  const [time = "", act = "", ...words] = inputs;
  const root = process.cwd();
  requireOwnHome(dirname(root));
  globalThis.Date = StandingDate as DateConstructor;
  standAt(time);
  const documents = await loadSource("services/documents.ts");
  const acts: Record<string, () => Promise<[failed: boolean, document: unknown]>> = {
    block: async () => [false, await documents.blockDocument(root, words[0], words[1])],
    done: async () => {
      const { data, failed } = await documents.doneDocument(root);
      return [failed, data];
    },
    note: async () => [false, await documents.noteDocument(root, { global: false, readText: async () => words[0] })],
  };
  const run = acts[act];
  if (!run) throw new Error(`The stand-in for ari has no act ${act}`);
  try {
    const [failed, document] = await run();
    return `${Number(failed)} ${JSON.stringify(document)}`;
  } catch (error) {
    return `${FAILED} ${error instanceof Error ? error.message : error}`;
  }
}

export const loopQueries: Record<string, Query> = {
  "loop-ari": standInAri,
  "run-leads": async () => {
    const { runPrompt } = await loadSource("services/run-prompt.ts");
    const root = join(process.cwd(), "project");
    const prompt = (lead: Json): Promise<string> => runPrompt(root, "lead", lead);
    const lines: string[] = [];
    for (const lead of JSON.parse(inputFile(0)) as Json[]) {
      const text = await prompt(lead);
      const start = text.indexOf(NO_STAGE) + NO_STAGE.length;
      lines.push(JSON.stringify(text.slice(start, text.lastIndexOf(RUN_RULES))));
    }
    return lines.join("\n");
  },
  "run-results": async () => {
    const { newestFailure, recordedResult } = await loadSource("services/run-turn.ts");
    return inputLines(({ attempts, before, record, stage }: ViewStory) => {
      const view = { stage, task: { contract: { budget: { attempts } }, record } };
      return JSON.stringify([recordedResult(view, before), newestFailure(view)]);
    });
  },
  "run-routes": async () => {
    const { parseConfig } = await loadSource("domain/config.ts");
    const { plannedRoutes } = await loadSource("services/run-loop.ts");
    return inputLines(({ agent, config }: RouteStory) => outcome(() => plannedRoutes(parseConfig(config), { agent })));
  },
};
