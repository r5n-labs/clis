import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";
import { CLI_ENTRY } from "../helpers/cli";

type Option = { name: string; description: string };
type CommandHelp = { description: string; options: Option[] };

const PACKAGE = join(import.meta.dir, "..", "..");
const ROOT = join(PACKAGE, "..", "..");
const PRINCIPLE =
  "5. **Small and fast.** No daemon, no server, no database. Every command is a foreground process that reads plain files. `ari run` can run for hours and starts agent processes; after a crash, the next `ari run` finds what the dead run left and stops only what it can prove it started. Output is deterministic: the same state produces the same bytes.";
const REPORT_KEYS = [
  "version",
  "run",
  "state",
  "root",
  "branch",
  "tip",
  "diverged",
  "startedAt",
  "endedAt",
  "reason",
  "warnings",
  "tasks",
  "waitingOn",
  "drafts",
  "notOnBranch",
  "recovered",
  "kept",
  "workers",
];

function read(...path: string[]): string {
  return readFileSync(join(...path), "utf8");
}

function section(text: string, heading: string): string {
  const start = text.indexOf(`\n${heading}\n`);
  if (start === -1) throw new Error(`no section ${heading}`);
  const level = heading.split(" ")[0] ?? "";
  const rest = text.slice(start + heading.length + 2);
  const next = rest.search(new RegExp(`\\n#{1,${level.length}} `));
  return next === -1 ? rest : rest.slice(0, next);
}

describe("the run queue's documentation", () => {
  test("ari run --help --json declares --all and --report and describes both modes", async () => {
    const result = await runProcess([process.execPath, CLI_ENTRY, "run", "--help", "--json"], {
      env: { ...process.env, NO_COLOR: "1" } as Record<string, string>,
    });
    expect(result.exitCode).toBe(0);
    const help = JSON.parse(result.stdout) as CommandHelp;
    const names = help.options.map((option) => option.name);

    expect(names).toContain("all");
    expect(names).toContain("report");
    expect(help.description).toContain("--all runs every ready task");
    expect(help.description).toContain("--report shows the last such run");
  });

  test("the README has an Unattended runs section with what a person needs", () => {
    const text = section(read(PACKAGE, "README.md"), "## Unattended runs");

    for (const name of [
      "ari run --all",
      "ari run --report",
      ".ari-worktrees",
      "run.copy",
      "run.setup",
      "bun install --frozen-lockfile",
      "ari/integration",
      "GEMINI_CLI_TRUST_WORKSPACE",
      "never pushes",
      "cd into the task worktree, then approve",
      "ari memory --sleep",
      "git rebase --onto",
      "git update-ref",
      "pgrep -l -g",
      "git merge ari/integration",
    ]) {
      expect([name, text.includes(name)]).toEqual([name, true]);
    }
  });

  test("the reference names every key, tag, file and report key", () => {
    const text = read(PACKAGE, "docs", "reference.md");

    for (const name of [
      "ari run --all",
      "ari run --report",
      "run.branch",
      "run.worktrees",
      "run.copy",
      "run.setup",
      "RunInProgress",
      "RunInTaskWorktree",
      "RunConfigUncommitted",
      "RunWorktreesLocation",
      "RunBranchUnusable",
      "TaskHeldElsewhere",
      "TaskDoneOnBranch",
      "refs/ari/backup/",
      "lock.json",
      "branch.json",
      "ari memory --sleep",
      "CLEF_API_URL",
      "CLEF_FLASH_API_KEY",
      ...REPORT_KEYS.map((key) => `"${key}"`),
    ]) {
      expect([name, text.includes(name)]).toEqual([name, true]);
    }
  });

  test("the design, the package guide, the security policy and .gitignore follow", () => {
    const design = read(PACKAGE, "docs", "design.md");

    expect(design.split("\n")).toContain(PRINCIPLE);
    for (const name of ["run/lock.json", "run/tasks/", "run/reports/"]) expect(design).toContain(name);
    expect(read(PACKAGE, "AGENTS.md")).toContain("services/run-queue/");
    const security = read(ROOT, "SECURITY.md");
    expect(security).toContain(".ari-worktrees");
    expect(security).toContain("run.copy");
    expect(security).toContain("CLEF_API_URL");
    expect(read(ROOT, ".gitignore").split("\n")).toContain("/.ari-worktrees/");
  });
});
