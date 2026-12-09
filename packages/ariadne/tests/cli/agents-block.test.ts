import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PREVIOUS_AGENTS_BLOCK } from "../helpers/agents-block";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";

type Option = { flag: string };
type Described = { name: string; path: string; options: Option[]; commands: Described[] };
type Help = { options: Option[]; commands: Described[] };
type Check = { name: string; status: string; hint: string | null };

const BEGIN = "<!-- ari:begin -->";
const END = "<!-- ari:end -->";
const ROOT_AGENTS = join(import.meta.dir, "..", "..", "..", "..", "AGENTS.md");
const ROOT_LINE_LIMIT = 150;
const DESIGN_BLOCK = [
  BEGIN,
  "## Ariadne",
  "",
  "This repository tracks work as Ariadne (`ari`) tasks. Work in this loop:",
  "",
  "1. Run `ari next` and follow the one action it prints.",
  "2. Change only files inside the active task's `scope`.",
  "3. Run `ari check` to evaluate the current stage's gates.",
  "4. Run `ari done`; it records evidence and advances. Fix what it reports and run it again.",
  "",
  "ari is this project's memory: record what you learn with `ari note \"<text>\"` (`--global` for the whole project) and reload a task's context with `ari context`. Never record tokens, private host names or personal data: `.ari/tasks/` and `.ari/knowledge/` are committed.",
  "Before you ask a person to approve a design, run `ari snapshot`.",
  'If you are stuck, ask a person with `ari block <id> --reason "<question>"` and stop. Only people run `ari approve`, `ari amend`, `ari resolve` and `ari trust`.',
  "Edit task contracts (`.ari/tasks/*.md`) and designs (`.ari/designs/*.md`), never other files under `.ari/`. `ari --help --json` describes every command.",
  END,
].join("\n");
const CODE_SPAN = /`([^`]+)`/g;
const OPTION = /^--[a-z][a-z-]*$/;
const NAME = /^[a-z][a-z-]*$/;

const repo = perTestRepo(() => createRepo({ initialise: false }));

function block(text: string): string {
  const start = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (start === -1 || end === -1) throw new Error("no ari block");
  return text.slice(start, end + END.length);
}

function namedCommands(text: string): string[][] {
  return [...text.matchAll(CODE_SPAN)]
    .map((match) => match[1] ?? "")
    .filter((span) => span.startsWith("ari "))
    .map((span) => span.split(" ").slice(1));
}

function resolveCommand(help: Help, words: readonly string[]): { command: Described | null; rest: string[] } {
  let level = help.commands;
  let command: Described | null = null;
  let index = 0;
  for (; index < words.length; index++) {
    const found = level.find((candidate) => candidate.name === words[index]);
    if (found === undefined) break;
    command = found;
    level = found.commands;
  }
  return { command, rest: words.slice(index) };
}

describe("the managed AGENTS.md block", () => {
  test("ari init writes the block of the design byte for byte", async () => {
    await expectOk(repo, ["init"]);

    expect(repo.read("AGENTS.md")).toBe(`${DESIGN_BLOCK}\n`);
  });

  test("every command and option the block names exists, and it names no removed integration", async () => {
    await expectOk(repo, ["init"]);
    const text = block(repo.read("AGENTS.md"));
    const help = await ariJson<Help>(repo, ["--help"]);
    const global = new Set(help.options.map((option) => option.flag));
    const named = namedCommands(text);

    expect(named.length).toBeGreaterThan(0);
    for (const words of named) {
      const known = words.filter((word) => NAME.test(word) || OPTION.test(word));
      const { command, rest } = resolveCommand(help, known);
      if (!OPTION.test(known[0] ?? "")) expect(command, `ari ${words.join(" ")}`).not.toBeNull();
      const flags = new Set([...global, ...(command?.options ?? []).map((option) => option.flag)]);
      for (const word of rest.filter((candidate) => OPTION.test(candidate))) {
        expect(flags.has(word), `ari ${words.join(" ")} names ${word}`).toBe(true);
      }
    }
    const noteFlags = resolveCommand(help, ["note"]).command?.options.map((option) => option.flag) ?? [];
    expect(noteFlags).toContain("--global");
    expect(text.toLowerCase()).not.toContain("skill");
    expect(text).not.toContain("MCP");
    for (const removed of ["ari mcp", "ari skills", "ari setup"]) expect(text).not.toContain(removed);
    expect(text).toContain("Never record tokens, private host names or personal data");
    expect(text).toContain("`.ari/tasks/` and `.ari/knowledge/` are committed");
    expect(text).toContain("Before you ask a person to approve a design, run `ari snapshot`.");
  });

  test("this repository's root AGENTS.md stays under its line limit, and any ari block in it is the current one", async () => {
    const root = readFileSync(ROOT_AGENTS, "utf8");

    expect(root.split("\n").length).toBeLessThanOrEqual(ROOT_LINE_LIMIT);
    if (root.includes(BEGIN)) expect(block(root)).toBe(DESIGN_BLOCK);
  });

  test("doctor reports ari 0.7's block as outdated, and ari init replaces it and keeps the text around it", async () => {
    await expectOk(repo, ["init"]);
    repo.write("AGENTS.md", `# Rules\n\n${PREVIOUS_AGENTS_BLOCK}\n\n## Footer\n`);

    const doctor = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as { checks: Check[] };
    expect(doctor.checks.find((check) => check.name === "AGENTS.md block")).toMatchObject({
      hint: "ari init",
      status: "warn",
    });

    await expectOk(repo, ["init"]);

    expect(repo.read("AGENTS.md")).toBe(`# Rules\n\n${DESIGN_BLOCK}\n\n## Footer\n`);
  });
});
