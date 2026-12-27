import fs from "node:fs";
import { dirname, join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { requireOwnHome } from "./own-home";
import { atTerminal, browsed, type Scripted, takeQuestions } from "./reference-browser";
import type { Act } from "./reference-guard";
import { checkout, inputFile, inputLines, loadSource, outcome, type Query } from "./reference-kit";
import { described, type Told, told } from "./reference-memory-commands";
import { standInForPeople } from "./reference-presence";
import { besideTheAnswer } from "./reference-review-runs";

type Json = Record<string, unknown>;
type Surroundings = { answers?: Scripted[]; columns?: number; tty?: boolean };
type Coded = { item: { code: string | null; kind: string; task: string | null; worktree: string } };
type Names = [code: string, name: string][];
type MadeTask = {
  author: string | null;
  code: string | null;
  id: string;
  kind: string;
  onto?: string;
  question: string | null;
  root: string;
  signer: string | null;
  stage: string | null;
  text: string;
  title: string;
};
type MadeTrust = { code: string | null; commands: Json[]; root: string; state: string; worktrees: string[] };
type Made = MadeTask | MadeTrust;
type Ending = { challenge: boolean; decisions: number; method: string; signatures: number };
type AskedScreen = Ending & { agents: boolean; choices: Made[]; columns: number; here: string };
type MadeOutcome = { made: Made; outcome: Json & { error?: Json; status: string } };

const REASONS_VARIABLE = "ARI_TEST_PRESENCE_REASONS";
const PRESENCE_VARIABLE = "ARI_TEST_PRESENCE";
const WIDE = 5000;
const JSON_FLAG = "--json";
const PICTURED = ["decisions", "revoke"];
/** What cli-core writes to standard error about a failure starts with this. */
const FAILURE_START = /│\n[▲■]/;
/** The same with its message, and with its hint when it has one. */
const FAILURE = /│\n[▲■] +(.*)\n(?:│\n● +(.*)\n)?/;
/** A tab in a question stands as two spaces in Blood, because its width depends on the place where it starts. */
const TAB = "\t";
const TAB_SHOWN = "  ";
const OTHER_WORKTREE = /\.d\/[^/]+$/;
const KEY_MODE = "mode";
const LONG_WORD = /^<long (\d+)>$/;

const withoutTabs = (own: Json): Json =>
  typeof own.message === "string" ? { ...own, message: own.message.replaceAll(TAB, TAB_SHOWN) } : own;

/** What a person at a terminal reads about a command that failed with `err`. */
function failureSaid(err: string): Json[] {
  const [, message, hint] = FAILURE.exec(stripVTControlCharacters(err)) ?? [];
  if (message === undefined) throw new Error(`cli-core told the failure in another way: ${JSON.stringify(err)}`);
  return [{ say: `warning: ${message}` }, ...(hint === undefined ? [] : [{ say: `hint: ${hint}` }])];
}

let pictures: string[] = [];

const isTask = (made: Made): made is MadeTask => "id" in made;

function decisionOf({ id, kind, onto, text }: MadeTask): Json {
  const words: Record<string, Json> = {
    answer: { answer: text },
    contract: { reason: text, ...(onto === undefined ? {} : { onto }) },
    stage: { by: text },
  };
  return { id, kind, ...words[kind] };
}

function choiceFrom(made: Made): Json {
  if (!isTask(made)) {
    const { code, commands, root, state, worktrees } = made;
    return { code, status: { commands, root, state }, subject: "trust", worktrees };
  }
  const { author, code, id, question, root, stage, title } = made;
  const task = { contract: { id, title }, record: { id, question } };
  return { author, code, decision: decisionOf(made), stage, state: { root, stored: { task } }, subject: "task" };
}

const preparedFrom = (made: Made): Json => {
  const summary = isTask(made) ? made.signer : null;
  return { choice: choiceFrom(made), signer: summary === null ? null : { summary } };
};

async function widely<T>(columns: number | undefined, run: () => Promise<T> | T): Promise<T> {
  const before = Object.getOwnPropertyDescriptor(process.stderr, "columns");
  Object.defineProperty(process.stderr, "columns", { configurable: true, value: columns });
  try {
    return await run();
  } finally {
    if (before === undefined) Reflect.deleteProperty(process.stderr, "columns");
    else Object.defineProperty(process.stderr, "columns", before);
  }
}

function reasonsSaid(): string[] {
  const path = process.env[REASONS_VARIABLE];
  if (path === undefined || !fs.existsSync(path)) return [];
  const lines = fs.readFileSync(path, "utf8").trimEnd().split("\n");
  fs.rmSync(path);
  return lines.map((line) => JSON.parse(line) as string);
}

/**
 * The words of a step with the present codes in place of their names. `<root>` stands for the main working tree,
 * `<long 12>` for a word of twelve letters, and a middle dot for nothing: it keeps a made secret from standing in one
 * piece in a story.
 */
function withCodes(argv: readonly string[], names: Names, root: string): string[] {
  const main = root.replace(OTHER_WORKTREE, "");
  const coded = (word: string) => names.reduce((text, [code, name]) => text.replaceAll(name, code), word);
  const long = (word: string) => word.replace(LONG_WORD, (_, count: string) => "a".repeat(Number(count)));
  return argv.map((word) => coded(long(word.replaceAll("<root>", main).replaceAll("·", ""))));
}

/** Only the characters of `err` when it holds a path below the story's home, whose length decides where a screen breaks. */
function withoutBreaks(err: string, root: string): string {
  const [own = ""] = err.split(FAILURE_START);
  const bare = own.replaceAll(/\s+/g, "");
  return bare.includes(dirname(root.replace(OTHER_WORKTREE, ""))) ? bare : own;
}

/** Keeps the texts whose digest a security key would sign, because the digest itself holds the path of the fixture. */
async function takePictures(): Promise<void> {
  const { mock } = await import("bun:test");
  const path = join(checkout, "packages/ariadne/src/domain/json.ts");
  const original = { ...(await import(path)) };
  mock.module(path, () => ({
    ...original,
    stableLine: (value: Json) => {
      const line = original.stableLine(value);
      if (PICTURED.some((key) => value !== null && typeof value === "object" && key in value)) pictures.push(line);
      return line;
    },
  }));
}

/** Runs `run` while the stand-in of a security key refuses, whatever it does in this story. */
async function withoutTouch(run: () => Promise<unknown>): Promise<void> {
  const mode = join(process.env.HOME ?? "", KEY_MODE);
  const before = fs.existsSync(mode) ? fs.readFileSync(mode, "utf8") : null;
  fs.writeFileSync(mode, "refuse\n");
  await run();
  if (before === null) fs.rmSync(mode);
  else fs.writeFileSync(mode, before);
}

export async function prepareApprovals(): Promise<void> {
  await takeQuestions();
  await takePictures();
}

export async function approveActs(root: string): Promise<Record<string, Act>> {
  const { defineCli } = await import(join(checkout, "packages/core/index.ts"));
  const { approve } = await loadSource("commands/approve.ts");
  const { propose } = await loadSource("commands/propose.ts");
  const { task } = await loadSource("commands/task.ts");
  const { check, done, next, scope } = await loadSource("commands/gates.ts");
  const { review } = await loadSource("commands/review.ts");
  const { collectInbox } = await loadSource("services/approvals/inbox.ts");
  const commands = [approve, propose, task, next, check, done, scope, review];
  const cli = defineCli({ bin: "ari", commands, description: "x", name: "x", version: "0" });

  const names = async (): Promise<Names> => {
    try {
      const { candidates } = (await collectInbox(root)) as { candidates: Coded[] };
      return candidates.flatMap(({ item }): Names => {
        return item.code === null ? [] : [[item.code, `<${item.kind} ${item.task ?? item.worktree}>`]];
      });
    } catch {
      return [];
    }
  };
  const inside = async <T>(run: () => Promise<T>): Promise<T> => {
    const directory = process.cwd();
    process.chdir(root);
    try {
      await standInForPeople();
      return await run();
    } finally {
      process.chdir(directory);
    }
  };
  const ran = async ({ answers, columns, tty }: Surroundings, argv: string[]): Promise<Json & Told> => {
    const run = () => told(() => cli.run(argv));
    if (!tty) return widely(undefined, run);
    return widely(columns ?? WIDE, async () => {
      if (answers === undefined) return atTerminal(run);
      const { ran: result, seen } = await browsed(root, answers, run);
      return { ...result, seen };
    });
  };
  const command: Act = (asked: Surroundings, ...argv: string[]) =>
    inside(async () => {
      const before = await names();
      pictures = [];
      const words = withCodes(argv, before, root);
      const { code, ...streams } = await ran(asked, words);
      const { err, out, seen, ...more } = { ...streams, ...besideTheAnswer(streams) };
      const said = reasonsSaid();
      const document = argv.includes(JSON_FLAG) && out !== "" ? JSON.parse(out) : null;
      const failure = document?.error;
      const isUnexplained = code !== 0 && out === "";
      const answer = {
        code,
        ...(isUnexplained ? {} : { err: withoutBreaks(err, root) }),
        ...(failure === undefined || document === null
          ? { out }
          : { failure: { ...failure, hint: failure.hint ?? "" } }),
        ...(said.length === 0 ? {} : { reasons: said }),
        ...more,
        ...(Array.isArray(seen)
          ? { seen: [...seen.map(withoutTabs), ...(isUnexplained ? failureSaid(err) : [])] }
          : {}),
      };
      const known = [...before, ...(await names())];
      return JSON.parse(known.reduce((text, [own, name]) => text.replaceAll(own, name), JSON.stringify(answer)));
    });
  return {
    ari: command,
    pictured: (...argv: string[]) =>
      inside(async () => {
        const before = await names();
        pictures = [];
        const presence = process.env[PRESENCE_VARIABLE];
        process.env[PRESENCE_VARIABLE] = "cancel";
        await standInForPeople();
        const words = withCodes(argv, before, root);
        await withoutTouch(() => told(() => cli.run(words)));
        process.env[PRESENCE_VARIABLE] = presence;
        reasonsSaid();
        return pictures;
      }),
    usage: (...lines: string[][]) =>
      inside(async () => {
        const answers: unknown[] = [];
        for (const argv of lines) {
          const { code, out } = await told(() => cli.run([...argv, JSON_FLAG]));
          const { error } = JSON.parse(out);
          answers.push(error === undefined ? [code] : [code, error._tag, error.message, error.hint ?? ""]);
        }
        return answers;
      }),
  };
}

const errorFrom = async ({ hint, message, tag }: Json): Promise<Error> => {
  const { Exit } = await import(join(checkout, "packages/core/index.ts"));
  return tag === null ? new Error(String(message)) : new Exit(message, hint ?? undefined, 1, { tag });
};

export const approveQueries: Record<string, Query> = {
  "approve-documents": async () => {
    const { approve } = await loadSource("commands/approve.ts");
    const { propose } = await loadSource("commands/propose.ts");
    const { task } = await loadSource("commands/task.ts");
    const { check, done, next, scope } = await loadSource("commands/gates.ts");
    return (await Promise.all([approve, propose, task, next, check, done, scope].map(described))).join("\n");
  },
  "approve-items": async () => {
    const { renderInbox, renderRefused } = await loadSource("commands/approve-render.ts");
    return inputLines((given: { command: string | null; items: Json[] }) =>
      JSON.stringify([renderInbox(given), renderRefused(given.items), JSON.stringify(given)]),
    );
  },
  "approve-outcomes": async () => {
    process.env.FORCE_COLOR = "1";
    const { decisionReport, renderDecided } = await loadSource("commands/approve-render.ts");
    const lines: string[] = [];
    for (const all of JSON.parse(inputFile(0)) as MadeOutcome[][]) {
      const decided: Json[] = [];
      for (const { made, outcome: own } of all) {
        const error = own.error === undefined ? {} : { error: await errorFrom(own.error) };
        decided.push({ choice: choiceFrom(made), outcome: { ...own, ...error } });
      }
      lines.push(JSON.stringify([renderDecided(decided), JSON.stringify(decisionReport(decided))]));
    }
    return lines.join("\n");
  },
  "approve-reasons": async () => {
    const { dialogReason } = await loadSource("commands/approve-reason.ts");
    return inputLines(({ choices, quoted }: { choices: Made[]; quoted: boolean }) =>
      outcome(() => dialogReason(choices.map(choiceFrom), quoted)),
    );
  },
  "approve-screens": async () => {
    process.env.FORCE_COLOR = "1";
    const { screenText } = await loadSource("commands/approve-screen.ts");
    const { decisionScreen, revokeScreen } = await loadSource("commands/approve-sections.ts");
    const agents = await loadSource("services/presence/agents.ts");
    requireOwnHome(process.cwd());
    process.env[PRESENCE_VARIABLE] = "cancel";
    await standInForPeople();
    const lines: string[] = [];
    for (const { agents: start, choices, columns, here, ...ending } of JSON.parse(inputFile(0)) as AskedScreen[]) {
      if (start) agents.writeAgentPermission("touch-id", null);
      else agents.removeAgentPermission();
      const screen = choices.length === 0 ? revokeScreen(here) : decisionScreen(here, choices.map(preparedFrom));
      lines.push(await widely(columns, () => JSON.stringify(screenText(screen, ending))));
    }
    return lines.join("\n");
  },
};
