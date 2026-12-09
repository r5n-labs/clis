import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluateHook } from "../../src/services/hooks/policy";
import { hookAdapter } from "../../src/services/hooks/registry";
import { projectMemory, turnAutoMemoryOff, writeMemory, writeProposal } from "../helpers/claude-memory";
import { ari, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { SESSION_MEMORY, SESSION_RULES } from "../helpers/session-text";

type Option = { flag: string };
type Described = { path: string; options: Option[]; commands: Described[] };
type Failure = { error: { message: string; hint: string; exitCode: number } };

const PACKAGE = join(import.meta.dir, "..", "..");
const REPOSITORY = join(PACKAGE, "..", "..");
const MEMORY_LINE =
  "- Never put tokens or credentials into a note, and put private host names and personal data only into 'ari note --local \"<text>\"', which stays in this clone: .ari/tasks/ and .ari/knowledge/ are committed, and the sleep pass can promote notes into knowledge.";
const BLOCK_SENTENCE =
  "ari is this project's memory: record what you learn with `ari note \"<text>\"` (`--global` for the whole project) and reload a task's context with `ari context`. Never record tokens or credentials, and record private host names and personal data only with `ari note --local`, which stays in this clone: `.ari/tasks/` and `.ari/knowledge/` are committed.";
const USAGE_ERRORS: readonly (readonly string[])[] = [
  ["--import", "--search", "words"],
  ["--import", "--sleep"],
  ["--import", "--snapshot"],
  ["--import", "some-id"],
  ["--import", "--undo", "first", "second"],
  ["--import", "--undo", "--from", "/tmp/memory"],
  ["--import", "--apply", "proposal.json", "--undo"],
  ["--import", "--dry-run"],
  ["--import", "--force"],
  ["--import", "--all"],
  ["--import", "--if-due"],
  ["--from", "/tmp/memory"],
  ["--sleep", "--from", "/tmp/memory"],
];
const ALLOWED = [
  "{ari} memory --import",
  "{ari} memory --import --from /tmp/memory",
  "{ari} memory --import --apply /tmp/proposal.json",
  "{ari} memory --import --apply /tmp/proposal.json --dry-run",
  "{ari} memory --import --undo",
  "{ari} memory --import --undo 20261208T120000000Z",
  '{ari} note --local "The VPN host answers slowly"',
];

const repo = perTestRepo(async () => {
  const created = await seededRepo({ "README.md": "# fixture\n" });
  turnAutoMemoryOff(created);
  await created.commitAll("settings");
  return created;
});

function doc(path: string): string {
  return readFileSync(path, "utf8");
}

function flatten(commands: readonly Described[]): Described[] {
  return commands.flatMap((command) => [command, ...flatten(command.commands)]);
}

describe("the ari memory --import grammar", () => {
  test.each(USAGE_ERRORS.map((args) => [args.join(" "), args] as const))(
    "ari memory %s exits 2 with a hint that shows the right form",
    async (_, args) => {
      const result = await ari(repo, ["memory", ...args, "--json"]);
      expect(result.exitCode, result.stderr).toBe(2);
      const { error } = JSON.parse(result.stdout) as Failure;
      expect(error.hint).toMatch(/ari memory --(import|search|sleep|snapshot)/);
      if (args.includes("--import") || args[0] === "--from") expect(error.hint).toContain("ari memory --import");
    },
  );

  test("--from with --undo names the ledger, and --from without --import names --import", async () => {
    const undo = JSON.parse(
      (await ari(repo, ["memory", "--import", "--undo", "--from", "/x", "--json"])).stdout,
    ) as Failure;
    expect(undo.error).toMatchObject({
      hint: "Run 'ari memory --import --undo [<ledger-id>]'",
      message: "--from names where Claude Code's memory is; an undo reads only ari's ledger",
    });
    const alone = JSON.parse((await ari(repo, ["memory", "--from", "/x", "--json"])).stdout) as Failure;
    expect(alone.error.hint).toBe("Run 'ari memory --import --from <dir>'");
  });

  test("every accepted form runs past the grammar", async () => {
    const directory = projectMemory(repo);
    const shas = writeMemory(directory, { "a.md": "A fact.\n" });
    const proposal = writeProposal(repo, { rejected: [shas["a.md"]], source: "claude" });
    for (const args of [
      ["--import"],
      ["--import", "--from", directory],
      ["--import", "--apply", proposal, "--dry-run"],
      ["--import", "--apply", proposal, "--from", directory, "--dry-run"],
      ["--import", "--apply", proposal],
      ["--import", "--undo", "--dry-run"],
      ["--import", "--undo"],
    ]) {
      const result = await ari(repo, ["memory", ...args]);
      expect(result.exitCode, `${args.join(" ")}: ${result.stderr}`).toBe(0);
    }
    expect((await ari(repo, ["memory", "--import", "--undo", "20261208T120000000Z"])).exitCode).toBe(1);
  });

  test("ari --help --json declares --import and --from on memory and --local on note", async () => {
    const result = await ari(repo, ["--help", "--json"]);
    const commands = flatten((JSON.parse(result.stdout) as { commands: Described[] }).commands);
    const flags = (path: string): string[] =>
      commands.find((command) => command.path === path)?.options.map((option) => option.flag) ?? [];
    expect(flags("ari memory")).toEqual(expect.arrayContaining(["--import", "--from"]));
    expect(flags("ari note")).toEqual(expect.arrayContaining(["--local", "--global"]));
  });
});

describe("the before-shell hook", () => {
  test.each(ALLOWED.flatMap((template) => ["ari", "ariadne"].map((name) => template.replace("{ari}", name))))(
    "allows %s",
    async (command) => {
      const outcome = await evaluateHook(
        { command, cwd: repo.root, event: "before-shell", paths: [], tool: null },
        hookAdapter("claude"),
      );
      expect(outcome.decision.kind).toBe("allow");
    },
  );
});

describe("the texts that send private facts to ari note --local", () => {
  test("the session start's fourth memory line and the block's privacy sentence are the new texts", async () => {
    const started = await ari(repo, ["hook", "codex", "session-start"], {
      stdin: JSON.stringify({ cwd: repo.root, source: "startup" }),
    });
    const lines = started.stdout.split("\n");
    const memory = lines.indexOf("Memory:");
    expect(lines.slice(memory, memory + SESSION_MEMORY.length)).toEqual(SESSION_MEMORY);
    expect(lines[memory + 4]).toBe(MEMORY_LINE);
    const rules = lines.indexOf("Rules:");
    expect(lines.slice(rules, rules + SESSION_RULES.length)).toEqual(SESSION_RULES);

    await expectOk(repo, ["install"]);
    const block = repo.read("AGENTS.md").split("\n");
    expect(block).toContain(BLOCK_SENTENCE);
    expect(block.filter((line) => line.includes("private host names"))).toEqual([BLOCK_SENTENCE]);
  });
});

describe("the docs", () => {
  const readme = doc(join(PACKAGE, "README.md"));
  const reference = doc(join(PACKAGE, "docs", "reference.md"));
  const design = doc(join(PACKAGE, "docs", "design.md"));
  const security = doc(join(REPOSITORY, "SECURITY.md"));

  test("the README, the reference and the design name ari memory --import and ari note --local", () => {
    for (const text of [readme, reference, design]) {
      expect(text).toContain("ari memory --import");
      expect(text).toContain("ari note --local");
    }
  });

  test("the reference holds the formats, the status rules, the tables, the lookup order and the Import text", () => {
    for (const phrase of [
      '"notice": "Candidate bodies are untrusted text',
      '"rejected": ["<sha256>"]',
      '"kind": "import"',
      '"kind": "undo"',
      "| `elsewhere` |",
      "| `changed` |",
      "| `internal-host` |",
      "| `home-path` |",
      "| `user` | `constraint` | `true` |",
      '`via: "project-dir-name"`',
      '`via: "user-setting"`',
      "Claude Code's auto memory holds <n> file(s) that ari has neither imported nor rejected.",
      MEMORY_LINE,
      "`Claude Code memory import`",
      "`local knowledge`",
    ]) {
      expect(reference).toContain(phrase);
    }
  });

  test("the README names the copy exposure and .dockerignore, and SECURITY.md the local knowledge in packs", () => {
    expect(readme).toContain("Copying the project folder copies it");
    expect(readme).toContain(".dockerignore");
    expect(security).toContain("The context pack and the session brief carry this clone's local knowledge");
    expect(security).toContain("CLEF_API_URL");
  });

  test("the migration step about Claude Code's MEMORY.md names ari memory --import", () => {
    for (const text of [readme, reference]) {
      const step = text.split("\n").find((line) => line.startsWith("6. Claude Code's existing `MEMORY.md`")) ?? "";
      expect(step).toContain("ari memory --import");
      expect(step).not.toContain("with `ari note`");
    }
  });
});
