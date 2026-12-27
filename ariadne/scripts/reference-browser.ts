import { mock } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { checkout, inputFile, loadSource, type Query } from "./reference-kit";

type Answer = number | string | null;
/** An answer, or one that comes once the file `gone` of the project has been removed. */
export type Scripted = Answer | { answer: Answer; gone: string };
type Choice = { disabled: boolean; hint: string; label: string; ticked: boolean };
type Given = { disabled?: boolean; hint?: string; label?: string; value: unknown };
type Listed = { initialValue?: unknown; initialValues?: unknown[]; message: string; options: Given[] };
type Asked = { at: number; choices: Choice[]; initial: string; kind: string; message: string; placeholder: string };
type Seen<T> = { ran: T; seen: unknown[] };
type Sized = { columns: number; label: string };

/** The end of the line about keys that cli-core writes above a question. */
const LAST_KEY_HINT = "Esc cancel";
const FRAMED_PROMPTS = "packages/core/src/framed-prompts.ts";
const TYPED_WORDS = [
  "builds",
  "bun npm",
  "",
  "  ",
  "src/**",
  "src/a/x.ts,docs/*.md",
  "/etc/**",
  "../x",
  "nothing matches this",
  "cache, scope",
  ",",
  "the",
];

class Seat {
  lines: unknown[] = [];
  #next = 0;
  #warned = false;

  constructor(
    readonly script: readonly Scripted[],
    readonly root: string,
  ) {}

  say(line: string): void {
    this.lines.push({ say: line });
  }

  /** A warning of one line leaves its advice to the line after it. */
  warn(line: string): void {
    this.say(`warning: ${line}`);
    this.#warned = !line.includes("\n");
  }

  inform(line: string): void {
    if (Bun.stripANSI(line).endsWith(LAST_KEY_HINT)) return;
    this.say(this.#warned ? `hint: ${line}` : line);
    this.#warned = false;
  }

  ask(asked: Asked): Answer {
    this.#warned = false;
    const given = this.script[this.#next++] ?? null;
    const isLate = given !== null && typeof given === "object";
    if (isLate) rmSync(join(this.root, given.gone));
    const answer = isLate ? given.answer : given;
    this.lines.push({ answer, ...asked });
    return answer;
  }
}

let seat: Seat | null = null;

const shownChoice = (given: Given, ticked: readonly unknown[]): Choice => ({
  disabled: given.disabled === true,
  hint: given.hint ?? "",
  label: given.label ?? String(given.value),
  ticked: ticked.includes(given.value),
});

const listed = (kind: string, { initialValue, initialValues = [], message, options }: Listed): Asked => {
  const choices = options.map((given) => shownChoice(given, initialValues));
  const first = Math.max(
    0,
    options.findIndex((given) => given.value === initialValue),
  );
  const after = choices.findIndex((choice, index) => index >= first && !choice.disabled);
  return { at: after, choices, initial: "", kind, message, placeholder: "" };
};

/** The index of the choice that `answer` stands for, or nothing for Escape. */
function pickedAt(choices: readonly Choice[], answer: Answer): number | null {
  const open = choices.flatMap(({ disabled }, index) => (disabled ? [] : [index]));
  if (answer === null) return null;
  if (typeof answer === "number") return open[answer % open.length] ?? null;
  return open.find((index) => choices[index]?.label.startsWith(answer)) ?? null;
}

const wanted = (label: string, index: number, answer: number | string): boolean =>
  typeof answer === "number" ? ((answer >> index) & 1) === 1 : answer.split(",").includes(label);

type Typed = {
  initialValue?: string;
  message: string;
  placeholder?: string;
  validate?: (value: string) => string | undefined;
};
type Said = (...words: string[]) => unknown;
type Prompts = Record<string, unknown> & {
  cancel: Said;
  intro: Said;
  log: Record<string, Said>;
  note: Said;
  outro: Said;
};

/** Whether cli-core says something about a command that has failed, for which it names the stream. */
const isFailure = ([, options]: readonly unknown[]): boolean =>
  typeof options === "object" && options !== null && "output" in options;

/** `said` while a person sits at the terminal, and otherwise what the function of clack `usual` does. */
const spoken =
  (usual: Said | undefined, said: (person: Seat, ...words: string[]) => void): Said =>
  (...words) =>
    seat === null || isFailure(words) ? usual?.(...words) : said(seat, ...words);

function seated(): Seat {
  if (seat === null) throw new Error("Nobody sits at the terminal of this step");
  return seat;
}

function scripted(original: Prompts): Record<string, unknown> {
  const cancelled = original.CANCEL_SYMBOL;
  return {
    ...original,
    confirm: async ({ initialValue, message }: { initialValue?: boolean; message: string }) => {
      const options = [
        { label: "Yes", value: true },
        { label: "No", value: false },
      ];
      const asked = listed("confirm", { initialValue: initialValue ?? true, message, options });
      const at = pickedAt(asked.choices, seated().ask(asked));
      return at === null ? cancelled : at === 0;
    },
    cancel: spoken(original.cancel, (person, line) => person.say(line ?? "")),
    intro: spoken(original.intro, (person, title) => person.say(title ?? "")),
    log: {
      ...original.log,
      error: spoken(original.log.error, (person, line) => person.say(`error: ${line}`)),
      info: spoken(original.log.info, (person, line) => person.inform(line ?? "")),
      success: spoken(original.log.success, (person, line) => person.say(line ?? "")),
      warn: spoken(original.log.warn, (person, line) => person.warn(line ?? "")),
    },
    multiselect: async (given: Listed) => {
      const answer = seated().ask(listed("many", given));
      if (answer === null) return cancelled;
      const chosen = given.options.filter(({ label, value }, index) => wanted(label ?? String(value), index, answer));
      return chosen.map(({ value }) => value);
    },
    note: spoken(original.note, (person, text, title) => person.say(`\n${title}\n\n${text}\n`)),
    outro: spoken(original.outro, (person, title) => person.say(title ?? "")),
    select: async (given: Listed) => {
      const asked = listed("select", given);
      const at = pickedAt(asked.choices, seated().ask(asked));
      return at === null ? cancelled : given.options[at]?.value;
    },
    text: async ({ initialValue: initial = "", message, placeholder: shown = "", validate }: Typed) => {
      const placeholder = initial === "" ? shown : "";
      for (;;) {
        const answer = seated().ask({ at: 0, choices: [], initial, kind: "text", message, placeholder });
        if (answer === null) return cancelled;
        const typed = typeof answer === "number" ? (TYPED_WORDS[answer % TYPED_WORDS.length] ?? "") : answer;
        if (validate?.(typed) === undefined) return typed;
      }
    },
  };
}

/** Lets `browsed` answer the questions of cli-core, which keeps the functions that it finds when it is loaded. */
export async function takeQuestions(): Promise<void> {
  const prompts = Bun.resolveSync("@clack/prompts", join(checkout, "packages/core"));
  const original = { ...(await import(prompts)) };
  const own = scripted(original);
  mock.module(prompts, () => own);
  const framed = join(checkout, FRAMED_PROMPTS);
  if (existsSync(framed)) mock.module(framed, () => ({ confirm: own.confirm, text: own.text }));
}

/** Shows a person only how each step of the spinner of cli-core ended, because a recording has no moving signs. */
export function takeSpinner(): void {
  mock.module(join(checkout, "packages/core/src/spinner.ts"), () => ({
    createSpinner: () => ({
      clear: () => undefined,
      error: (line: string) => seated().say(line),
      start: () => undefined,
      stop: (line: string) => seated().say(line),
    }),
    failRunningSpinners: () => undefined,
  }));
}

/** Runs `run` for a person at a terminal who gives the answers `script`, and returns what they saw. */
export async function browsed<T>(root: string, script: readonly Scripted[], run: () => Promise<T>): Promise<Seen<T>> {
  const person = new Seat(script, root);
  seat = person;
  try {
    return { ran: await atTerminal(run), seen: person.lines };
  } finally {
    seat = null;
  }
}

/** Runs `run` with a terminal on the standard streams, as far as a program can tell. */
export async function atTerminal<T>(run: () => Promise<T>, columns = 5000): Promise<T> {
  const streams = [process.stdin, process.stdout, process.stderr];
  const before = streams.map((stream) => Object.getOwnPropertyDescriptor(stream, "isTTY"));
  const width = Object.getOwnPropertyDescriptor(process.stdout, "columns");
  for (const stream of streams) Object.defineProperty(stream, "isTTY", { configurable: true, value: true });
  Object.defineProperty(process.stdout, "columns", { configurable: true, value: columns });
  try {
    return await run();
  } finally {
    for (const [index, stream] of streams.entries()) restore(stream, "isTTY", before[index]);
    restore(process.stdout, "columns", width);
  }
}

function restore(owner: object, name: string, before: PropertyDescriptor | undefined): void {
  if (before === undefined) Reflect.deleteProperty(owner, name);
  else Object.defineProperty(owner, name, before);
}

export const browserQueries: Record<string, Query> = {
  "memory-labels": async () => {
    const { option } = await loadSource("commands/memory/browse-format.ts");
    const shown = ({ columns, label }: Sized) => atTerminal(async () => option("x", label).label, columns);
    const lines: string[] = [];
    for (const sized of JSON.parse(inputFile(0)) as Sized[]) lines.push(JSON.stringify(await shown(sized)));
    return lines.join("\n");
  },
};
