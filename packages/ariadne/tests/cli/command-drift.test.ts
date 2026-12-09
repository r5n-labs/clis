import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { Glob } from "bun";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";

type Option = { flag: string };
type Described = { name: string; options: Option[]; commands: Described[] };
type Help = { options: Option[]; commands: Described[]; retired: { path: string; replacement: string }[] };
type Mention = { file: string; text: string };

const PACKAGE = join(import.meta.dir, "..", "..");
const REPOSITORY = join(PACKAGE, "..", "..");
const DOCS = [
  join(PACKAGE, "README.md"),
  join(PACKAGE, "docs/reference.md"),
  join(PACKAGE, "docs/design.md"),
  join(PACKAGE, "AGENTS.md"),
  join(REPOSITORY, "SECURITY.md"),
  join(REPOSITORY, "packages/argus/docs/ariadne.md"),
];
const BINARIES = ["ari", "ariadne"];
const HELP_COMMAND: Described = { commands: [], name: "help", options: [{ flag: "--all" }] };
const LEGACY_DENIED = ["trust", "amend", "resolve", "hooks uninstall", "snapshot restore"];
const MIGRATION_HEADING = "Migrating from 0.7";
const PLACEHOLDER = /\$\{[^}]*\}/g;
const SOURCE_SPAN = /(['"`])((?:ari|ariadne) [a-z][^\n]*?)\1/g;
const QUOTED_SPAN = /(['`])((?:ari|ariadne) [a-z][^'`\n]*)\1/g;
const INLINE_SPAN = /`([^`\n]+)`/g;
const FENCE = /^\s*(`{3,}|~{3,})/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const COMMAND_END = /\s(?:#|&&|\|\||\||;)\s?.*$/;
const REVIEWED_LEGACY: readonly Mention[] = [
  { file: "src/services/hooks/shell-policy.ts", text: "ari hooks uninstall" },
  { file: "src/services/hooks/shell-policy.ts", text: "ari <x>" },
  { file: "src/services/legacy/detect.ts", text: "ari mcp serve" },
  { file: "src/services/legacy/skills.ts", text: "ari skills install" },
  { file: "src/services/legacy/skills.ts", text: "ari skills uninstall" },
  { file: "src/services/doctor/legacy.ts", text: "ari mcp serve" },
  { file: "src/services/install/planner.ts", text: "ari mcp serve" },
];
const FIXTURE = [
  "# Guide",
  "",
  "Run `ari show x`, `ari agents detect`, `ari hooks install` or `ari knowledge search q`.",
  "Save with `ari memory --snapshts`.",
  "",
  "```sh",
  "ari ready x",
  "```",
  "",
  "## Migrating from 0.7",
  "",
  "`ari new` became `ari task --new`.",
  "",
  "## Shell hook",
  "",
  "It denies `ari approve`, `ari uninstall`, `ari trust` and `ari amend`.",
  "",
].join("\n");

let help: Help;

beforeAll(async () => {
  const repo = await createRepo({ initialise: false });
  try {
    help = await ariJson<Help>(repo, ["--help"]);
  } finally {
    repo.dispose();
  }
});

function words(span: string): string[] {
  return span
    .replace(PLACEHOLDER, "<x>")
    .replace(COMMAND_END, "")
    .split(/\s+/)
    .filter((word) => word.length > 0);
}

function retiredPrefix(command: readonly string[]): string | null {
  const paths = help.retired.map((entry) => entry.path.split(" ").slice(1));
  const found = paths.find((path) => path.every((word, index) => command[index] === word));
  return found === undefined ? null : found.join(" ");
}

function problem(span: string, allowedRetired: readonly string[] = []): string | null {
  const [, ...rest] = words(span);
  const retired = retiredPrefix(rest);
  if (retired !== null) return allowedRetired.includes(retired) ? null : `"${span}" names the retired "ari ${retired}"`;
  let level = [...help.commands, HELP_COMMAND];
  let reached: Described | undefined;
  let index = 0;
  for (; index < rest.length; index++) {
    const found = level.find((command) => command.name === rest[index]);
    if (found === undefined) break;
    reached = found;
    level = found.commands;
  }
  if (reached === undefined) return `"${span}" names no command`;
  const declared = new Set([...help.options, ...reached.options].map((option) => option.flag));
  const unknown = rest
    .filter((word) => word.startsWith("--"))
    .map((word) => word.split("=")[0] ?? word)
    .filter((flag) => !declared.has(flag));
  return unknown.length === 0 ? null : `"${span}" gives ari ${reached.name} the undeclared ${unknown.join(", ")}`;
}

function startsCommand(span: string): boolean {
  const [binary, word] = span.trim().split(/\s+/);
  return BINARIES.includes(binary ?? "") && /^[a-z]/.test(word ?? "");
}

function documentProblems(text: string): { checked: number; problems: string[] } {
  const problems: string[] = [];
  let checked = 0;
  let fence: string | null = null;
  let migration: number | null = null;
  for (const line of text.split("\n")) {
    const heading = fence === null ? HEADING.exec(line) : null;
    if (heading !== null) {
      const level = heading[1]?.length ?? 0;
      if (migration !== null && level <= migration) migration = null;
      if (migration === null && (heading[2] ?? "").includes(MIGRATION_HEADING)) migration = level;
    }
    const marker = FENCE.exec(line)?.[1];
    if (marker !== undefined) {
      fence = fence === null ? marker : marker.startsWith(fence) ? null : fence;
      continue;
    }
    if (migration !== null) continue;
    const denyList = line.includes("`ari approve`") && line.includes("`ari uninstall`");
    const spans = fence !== null ? [line.trim()] : [...line.matchAll(INLINE_SPAN)].map((match) => match[1] ?? "");
    for (const span of spans.filter(startsCommand)) {
      checked++;
      const found = problem(span, denyList ? LEGACY_DENIED : []);
      if (found !== null) problems.push(found);
    }
  }
  return { checked, problems };
}

function sourceMentions(): Mention[] {
  return [...new Glob("src/**/*.ts").scanSync(PACKAGE)]
    .sort()
    .flatMap((file) =>
      [...readFileSync(join(PACKAGE, file), "utf8").matchAll(SOURCE_SPAN)].map((match) => ({
        file,
        quote: match[1],
        text: words(match[2] ?? "").join(" "),
      })),
    )
    .filter((mention) => {
      const second = mention.text.split(" ")[1] ?? "";
      const command = help.commands.some((candidate) => candidate.name === second);
      const retired = retiredPrefix(mention.text.split(" ").slice(1)) !== null;
      return mention.quote === "'" || command || retired;
    })
    .map(({ file, text }) => ({ file, text }));
}

describe("the command checker", () => {
  test("reports retired paths and undeclared options in inline spans and fenced lines outside the exempt regions", () => {
    const { checked, problems } = documentProblems(FIXTURE);

    expect(checked).toBe(10);
    expect(problems).toEqual([
      '"ari show x" names the retired "ari show"',
      '"ari agents detect" names the retired "ari agents detect"',
      '"ari hooks install" names the retired "ari hooks install"',
      '"ari knowledge search q" names the retired "ari knowledge search"',
      '"ari memory --snapshts" gives ari memory the undeclared --snapshts',
      '"ari ready x" names the retired "ari ready"',
    ]);
  });
});

describe("the commands that ari tells a reader to run", () => {
  const repo = perTestRepo(() => createRepo({ initialise: false }));

  test("every retired entry's replacement starts with a live command", () => {
    for (const entry of help.retired) expect(problem(entry.replacement), entry.path).toBeNull();
  });

  test("ari next --json names only live commands", async () => {
    await expectOk(repo, ["install"]);
    const next = await ariJson<{ commands: string[] }>(repo, ["next"]);

    expect(next.commands).toEqual(['ari task --new "<title>"']);
    for (const command of next.commands) expect(problem(command)).toBeNull();
  });

  test("the session-start text and the managed AGENTS.md block name only live commands", async () => {
    await expectOk(repo, ["install"]);
    const started = await ari(repo, ["hook", "claude", "session-start"], {
      stdin: JSON.stringify({ cwd: repo.root, source: "startup" }),
    });
    const texts = [started.stdout, repo.read("AGENTS.md")];
    const spans = texts.flatMap((text) => [...text.matchAll(QUOTED_SPAN)].map((match) => match[2] ?? ""));

    expect(spans.length).toBeGreaterThan(10);
    expect(spans.flatMap((span) => problem(span) ?? [])).toEqual([]);
  });

  test("ari's source names only live commands, apart from the reviewed legacy mentions", () => {
    const mentions = sourceMentions();
    const failing = mentions
      .filter(({ text }) => problem(text) !== null)
      .filter(({ file, text }) => !REVIEWED_LEGACY.some((legacy) => legacy.file === file && legacy.text === text));

    expect(mentions.length).toBeGreaterThan(100);
    expect(failing).toEqual([]);
  });
});

describe("the documentation", () => {
  test.each(DOCS.map((file) => [relative(REPOSITORY, file), file]))(
    "%s names only live commands with declared options",
    (_name, file) => {
      const { checked, problems } = documentProblems(readFileSync(file, "utf8"));

      expect(checked).toBeGreaterThan(0);
      expect(problems).toEqual([]);
    },
  );
});
