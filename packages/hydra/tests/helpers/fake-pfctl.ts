import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export type FakeAnchor = { rules: string[]; tables: Record<string, string[]> };

export type FakePfState = {
  anchors: Record<string, FakeAnchor>;
  enabled: boolean;
  fail: Record<string, string>;
  hang: string[];
  loads: { anchor: string; file: string; mode: number; text: string }[];
  mainRules: string[];
  nextToken: number;
  rewrite: Record<string, string>;
  tokens: string[];
};

export type FakePfctl = {
  binary: string;
  calls(): string[][];
  read(): FakePfState;
  update(change: (state: FakePfState) => void): void;
};

export const STOCK_MAIN_RULES = ['scrub-anchor "com.apple/*" all fragment reassemble', 'anchor "com.apple/*" all'];

const EXECUTABLE = 0o755;
const MODE_BITS = 0o777;
const STATE_FILE = "pfctl-state.json";
const CALLS_FILE = "pfctl-calls.log";
const HANG_MS = 120_000;
const FAILURE = 1;
const FIRST_TOKEN = 7_000_000_001;
const TABLE_LINE = /^table <([a-z0-9_]+)> \w+(?: \{ (.*) \})?$/;

export function fakePfctl(dir: string, initial: Partial<FakePfState> = {}): FakePfctl {
  mkdirSync(dir, { recursive: true });
  const binary = join(dir, "pfctl");
  save(dir, {
    anchors: {},
    enabled: false,
    fail: {},
    hang: [],
    loads: [],
    mainRules: STOCK_MAIN_RULES,
    nextToken: FIRST_TOKEN,
    rewrite: {},
    tokens: [],
    ...initial,
  });
  writeFileSync(binary, `#!/bin/sh\nexec '${process.execPath}' '${import.meta.path}' '${dir}' "$@"\n`);
  chmodSync(binary, EXECUTABLE);
  return {
    binary,
    calls: () => {
      const path = join(dir, CALLS_FILE);
      if (!existsSync(path)) return [];
      return readFileSync(path, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as string[]);
    },
    read: () => load(dir),
    update: (change) => {
      const state = load(dir);
      change(state);
      save(dir, state);
    },
  };
}

function load(dir: string): FakePfState {
  return JSON.parse(readFileSync(join(dir, STATE_FILE), "utf8")) as FakePfState;
}

function save(dir: string, state: FakePfState): void {
  const path = join(dir, STATE_FILE);
  writeFileSync(`${path}.tmp`, JSON.stringify(state));
  renameSync(`${path}.tmp`, path);
}

function option(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function fail(message: string): never {
  process.stderr.write(`No ALTQ support in kernel\nALTQ related functions disabled\n${message}\n`);
  process.exit(FAILURE);
}

function parseAnchor(text: string, rewrite: Record<string, string>): FakeAnchor {
  const anchor: FakeAnchor = { rules: [], tables: {} };
  for (const line of text.split("\n").map((entry) => entry.trim())) {
    if (line.length === 0) continue;
    const table = TABLE_LINE.exec(line);
    if (table) {
      anchor.tables[table[1] as string] = table[2] ? table[2].split(", ") : [];
      continue;
    }
    anchor.rules.push(rewrite[line] ?? line);
  }
  return anchor;
}

async function main(dir: string, args: string[]): Promise<void> {
  appendFileSync(join(dir, CALLS_FILE), `${JSON.stringify(args)}\n`);
  const state = load(dir);
  const joined = args.join(" ");
  if (state.hang.some((entry) => joined.includes(entry))) await Bun.sleep(HANG_MS);
  const failure = Object.entries(state.fail).find(([entry]) => joined.includes(entry));
  if (failure) fail(failure[1]);
  const anchorName = option(args, "-a");
  if (args[0] === "-E") {
    const token = String(state.nextToken++);
    state.tokens.push(token);
    state.enabled = true;
    save(dir, state);
    process.stderr.write(`No ALTQ support in kernel\nALTQ related functions disabled\npf enabled\nToken : ${token}\n`);
    return;
  }
  if (args[0] === "-X") {
    const token = args[1] ?? "";
    if (!state.tokens.includes(token)) fail("pfctl: DIOCSTOPREF: No such process");
    state.tokens = state.tokens.filter((other) => other !== token);
    state.enabled = state.tokens.length > 0;
    save(dir, state);
    process.stderr.write(state.enabled ? "pf not disabled\n" : "pf disabled\n");
    return;
  }
  if (option(args, "-s") === "info") {
    process.stdout.write(
      `Status: ${state.enabled ? "Enabled" : "Disabled"} for 0 days 00:00:01           Debug: Urgent\n`,
    );
    return;
  }
  if (option(args, "-s") === "rules" && anchorName === undefined) {
    process.stdout.write(state.mainRules.map((rule) => `${rule}\n`).join(""));
    return;
  }
  const file = option(args, "-f");
  if (anchorName !== undefined && file !== undefined) {
    const text = readFileSync(file, "utf8");
    state.anchors[anchorName] = parseAnchor(text, state.rewrite);
    state.loads.push({ anchor: anchorName, file, mode: statSync(file).mode & MODE_BITS, text });
    save(dir, state);
    return;
  }
  const anchor = anchorName === undefined ? undefined : state.anchors[anchorName];
  if (option(args, "-s") === "rules") {
    if (!anchor) fail("pfctl: DIOCGETRULES: Invalid argument");
    process.stdout.write(anchor.rules.map((rule) => `${rule}\n`).join(""));
    return;
  }
  const table = option(args, "-t");
  if (table !== undefined && option(args, "-T") === "show") {
    const entries = anchor?.tables[table];
    if (!entries) fail("pfctl: Table does not exist.");
    process.stdout.write(entries.map((entry) => `   ${entry}\n`).join(""));
    return;
  }
  fail(`pfctl: the fake does not know ${joined}`);
}

if (import.meta.main) {
  const [dir, ...args] = process.argv.slice(2);
  await main(dir as string, args);
}
