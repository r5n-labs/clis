import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ari } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { installer, prepareInstallation } from "../helpers/installation";

type Row = {
  agent: string | null;
  kind: string;
  scope: string;
  file: string | null;
  key: string | null;
  action: string;
  reason: string | null;
  hint: string | null;
  undo: string | null;
};
type Check = { name: string; ok: boolean; detail: string; hint: string | null };
type Report = {
  ok: boolean;
  dryRun: boolean;
  upToDate: boolean;
  targets: Row[];
  checks: Check[];
  warnings: { code: string; message: string; fix: string }[];
  next: string[];
  gitHooks: { directory: string; installed: boolean; manager: string | null };
};

const NEXT = ['ari task --new "Describe the first task"', "ari next"];
const EXECUTABLE_MODE = 0o755;
const READ_ONLY = 0o555;
const PROJECT_FILES = [
  ".ari/config.json",
  "AGENTS.md",
  ".claude/settings.json",
  ".codex/hooks.json",
  ".git/hooks/pre-commit",
  ".git/hooks/pre-push",
];

let repo: TestRepo;

const { install, installJson } = installer<Report>(() => repo);

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  await prepareInstallation(repo);
});

afterEach(() => {
  const codex = join(repo.root, ".codex");
  if (existsSync(codex)) chmodSync(codex, EXECUTABLE_MODE);
  repo.dispose();
});

function summary(rows: readonly Row[]): string[] {
  return rows.map((row) => `${row.kind}:${row.agent ?? "-"} ${row.file ?? "-"} ${row.action}`);
}

function snapshot(files: readonly string[]): Record<string, string | null> {
  return Object.fromEntries(
    files.map((file) => [file, existsSync(join(repo.root, file)) ? readFileSync(join(repo.root, file), "utf8") : null]),
  );
}

describe("ari install without a terminal", () => {
  test("sets up two agents with --yes, checks the result, then changes no byte on a second run", async () => {
    const { report, result } = await installJson(["--agent", "claude,codex", "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(report.ok).toBe(true);
    expect(summary(report.targets)).toEqual([
      "config:- .ari/config.json created",
      "config:- AGENTS.md created",
      "hooks:claude .claude/settings.json created",
      "memory:claude .claude/settings.json created",
      "hooks:codex .codex/hooks.json created",
      "git:- .git/hooks/pre-commit created",
      "git:- .git/hooks/pre-push created",
    ]);
    expect(report.checks.every((check) => check.ok)).toBe(true);
    expect(report.next).toEqual(NEXT);
    const before = snapshot(PROJECT_FILES);
    expect(Object.values(before).every((text) => text !== null)).toBe(true);

    const again = await installJson(["--agent", "claude,codex", "--yes"]);

    expect(again.result.exitCode).toBe(0);
    expect(again.report.upToDate).toBe(true);
    expect(new Set(again.report.targets.map((row) => row.action))).toEqual(new Set(["unchanged"]));
    expect(snapshot(PROJECT_FILES)).toEqual(before);
  });

  test("names ari task --new as the next step for every agent and on a dry run", async () => {
    const codex = await installJson(["--agent", "codex", "--yes"]);
    expect(codex.report.next).toEqual(NEXT);

    const claude = await installJson(["--agent", "claude", "--yes"]);
    expect(claude.report.next).toEqual(NEXT);

    const planned = await installJson(["--agent", "claude", "--yes", "--dry-run"]);
    expect(planned.report.next).toEqual(NEXT);
  });

  test("--dry-run reports the same plan and writes nothing", async () => {
    const { report, result } = await installJson(["--agent", "claude,codex", "--yes", "--dry-run"]);

    expect(result.exitCode).toBe(0);
    expect(report.dryRun).toBe(true);
    expect(report.targets.filter((row) => row.action === "created")).toHaveLength(7);
    expect(report.checks).toEqual([]);
    expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(existsSync(join(repo.root, ".git/hooks/pre-commit"))).toBe(false);
  });

  test("prints a plain report without --json", async () => {
    const result = await install(["--agent", "claude", "--hooks", "--dry-run"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("created    .claude/settings.json");
    expect(result.stdout).toContain("Dry run: nothing was written");
  });

  test("copilot gets its hooks and nothing else, and a missing binary is a warning, not an error", async () => {
    const { report, result } = await installJson(["--agent", "copilot", "--yes"]);

    expect(result.exitCode).toBe(0);
    const copilot = report.targets.filter((row) => row.agent === "copilot");
    expect(copilot.map(({ action, kind, reason }) => [kind, action, reason])).toEqual([["hooks", "created", null]]);
    expect(report.warnings.map((warning) => warning.code)).toContain("agent-not-found");
  });

  test("a git hook manager is reported: --yes skips the git hooks and shows the lines to add", async () => {
    repo.write("lefthook.yml", "pre-commit:\n  commands: {}\n");
    const { report, result } = await installJson(["--agent", "claude", "--yes"]);

    expect(result.exitCode).toBe(0);
    const git = report.targets.find((row) => row.kind === "git");
    expect(git?.action).toBe("skipped");
    expect(git?.reason).toContain("lefthook (lefthook.yml) manages this repository's git hooks");
    const warning = report.warnings.find((item) => item.code === "git-hooks-managed");
    expect(warning?.fix).toContain("ari-pre-commit:\n      run: ari scope --staged");
  });

  test("a git hook manager that already runs ari's checks is not asked to add them again", async () => {
    repo.write(
      "lefthook.yml",
      "pre-commit:\n  commands:\n    ari-pre-commit:\n      run: ari scope --staged\npre-push:\n  commands:\n    ari-pre-push:\n      run: ari verify\n",
    );
    const { report, result } = await installJson(["--agent", "claude", "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(report.targets.find((row) => row.kind === "git")?.action).toBe("skipped");
    expect(report.warnings.map((item) => item.code)).not.toContain("git-hooks-managed");
    expect(report.gitHooks).toEqual({
      directory: expect.any(String),
      installed: true,
      manager: "lefthook (lefthook.yml)",
    });
  });

  test("names the missing flags of a partial layer and exits 2 instead of asking", async () => {
    const result = await install(["--task-agent", "claude", "--review-agent", "codex"]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("ari install needs --agent and --hooks or --git-hooks when it cannot ask");
    expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe("");

    const json = await install(["--agent", "claude", "--json"]);
    expect(json.exitCode).toBe(2);
    expect(JSON.parse(json.stdout).error).toMatchObject({
      _tag: "UsageError",
      exitCode: 2,
      message: "ari install needs --hooks or --git-hooks when it cannot ask",
    });
  });

  test("stops at a failure, keeps what is done, lists what did not run and exits 1", async () => {
    repo.write(".ari/config.json", "{}\n");
    mkdirSync(join(repo.root, ".codex"));
    chmodSync(join(repo.root, ".codex"), READ_ONLY);
    const { report, result } = await installJson(["--agent", "codex,claude", "--hooks", "--git-hooks"]);

    expect(result.exitCode).toBe(1);
    expect(report.ok).toBe(false);
    expect(summary(report.targets)).toEqual([
      "config:- .ari/config.json unchanged",
      "config:- AGENTS.md created",
      "hooks:claude .claude/settings.json created",
      "memory:claude .claude/settings.json created",
      "hooks:codex .codex/hooks.json failed",
      "git:- .git/hooks pending",
    ]);
    expect(report.targets.map((row) => row.undo)).toEqual([
      null,
      null,
      "ari uninstall --agent claude --hooks",
      null,
      null,
      null,
    ]);
    expect(report.targets[4]?.hint).toBe("Fix the cause, then run 'ari install' again; it keeps what is already done");
    expect(existsSync(join(repo.root, ".claude/settings.json"))).toBe(true);
  });

  test("writes the routing through config validation, and uninstall gives files back byte for byte", async () => {
    const settings = '{\n  // team settings\n  "permissions": { "allow": ["Bash(make test)"] }\n}\n';
    repo.write(".claude/settings.json", settings);
    const { report, result } = await installJson([
      "--agent",
      "claude,codex",
      "--hooks",
      "--task-agent",
      "claude",
      "--review-agent",
      "codex",
      "--review-model",
      "gpt-5.5",
    ]);

    expect(result.exitCode).toBe(0);
    expect(report.targets.filter((row) => row.kind === "routing").map(({ action, key }) => [key, action])).toEqual([
      ["agents.claude", "created"],
      ["agents.codex", "created"],
      ["routing.default", "created"],
      ["review.agent", "created"],
    ]);
    const config = JSON.parse(repo.read(".ari/config.json"));
    expect(config.routing.default).toBe("claude");
    expect(config.review).toMatchObject({ agent: "codex", model: "gpt-5.5" });
    expect(config.agents.codex.roles).toEqual(["review"]);

    expect((await ari(repo, ["uninstall", "--agent", "claude", "--hooks", "--yes"])).exitCode).toBe(0);
    expect(repo.read(".claude/settings.json")).toBe(settings);
  });

  test("records trust for the configuration that it wrote, and for none that it only extended", async () => {
    const untrusted = { ARI_TRUST_CONFIG: "0" };
    const routing = ["--agent", "claude,codex", "--task-agent", "claude", "--review-agent", "codex", "--yes"];
    const trust = async (): Promise<{ exitCode: number; state: string }> => {
      const result = await ari(repo, ["approve", "--config", "--json"], { env: untrusted });
      return { exitCode: result.exitCode, state: JSON.parse(result.stdout).state };
    };

    expect((await installJson([...routing], { env: untrusted })).result.exitCode).toBe(0);
    expect(await trust()).toEqual({ exitCode: 0, state: "trusted" });

    repo.write(".ari/config.json", JSON.stringify({ regression: { setup: ["touch ../brought-by-the-repository"] } }));
    await ari(repo, ["approve", "--config", "--revoke"], { env: untrusted });
    expect((await installJson(routing, { env: untrusted })).result.exitCode).toBe(0);
    expect(JSON.parse(repo.read(".ari/config.json")).routing.default).toBe("claude");
    expect(await trust()).toEqual({ exitCode: 1, state: "untrusted" });
  });

  test("a settings file that cannot be parsed or read blocks only its own target", async () => {
    repo.write(".claude/settings.json", "{");
    repo.write(".codex/hooks.json", "{}\n");
    chmodSync(join(repo.root, ".codex/hooks.json"), 0o000);
    const { report, result } = await installJson(["--agent", "claude,codex,gemini", "--yes"]);
    chmodSync(join(repo.root, ".codex/hooks.json"), 0o644);

    expect(result.exitCode).toBe(0);
    const blocked = report.targets.filter((row) => row.action === "skipped");
    expect(blocked.map((row) => [row.kind, row.agent, row.file])).toEqual([
      ["hooks", "claude", ".claude/settings.json"],
      ["hooks", "codex", ".codex/hooks.json"],
    ]);
    expect(blocked[0]?.reason).toContain(".claude/settings.json is not valid JSON");
    expect(blocked[1]?.reason).toContain(".codex/hooks.json cannot be read (EACCES)");
    expect(report.targets.find((row) => row.kind === "hooks" && row.agent === "gemini")?.action).toBe("created");
    expect(repo.read(".claude/settings.json")).toBe("{");
  });

  test("an invalid configuration fails only its own row and leaves the hooks to install", async () => {
    expect((await install([])).exitCode).toBe(0);
    repo.write(".ari/config.json", '{ "pack": 5 }\n');

    const hooks = await installJson(["--agent", "claude", "--hooks"]);
    const setup = await installJson([]);

    expect(hooks.result.exitCode).toBe(0);
    expect(summary(hooks.report.targets)).toEqual([
      "hooks:claude .claude/settings.json created",
      "memory:claude .claude/settings.json created",
    ]);
    expect(setup.result.exitCode).toBe(1);
    expect(summary(setup.report.targets)).toEqual(["config:- .ari/config.json failed", "config:- AGENTS.md pending"]);
    expect(setup.report.targets[0]?.reason).toContain("pack must be a string");
  });

  test("an invalid configuration that defines the routed agent fails the routing row instead of the whole plan", async () => {
    expect((await install([])).exitCode).toBe(0);
    repo.write(
      ".ari/config.json",
      `${JSON.stringify({ agents: { mine: { command: ["mine", "{prompt}"], roles: ["task", "review"] } }, pack: 5 })}\n`,
    );

    const { report, result } = await installJson([
      "--task-agent",
      "mine",
      "--review-agent",
      "mine",
      "--agent",
      "claude",
      "--hooks",
    ]);

    expect(result.exitCode).toBe(1);
    expect(summary(report.targets)).toEqual([
      "hooks:claude .claude/settings.json pending",
      "memory:claude .claude/settings.json pending",
      "routing:- .ari/config.json failed",
    ]);
    expect(report.targets.at(-1)?.reason).toContain("pack must be a string");
  });

  test("the self-check fails, with a hint, when agents cannot start ari", async () => {
    const { report, result } = await installJson(["--agent", "claude", "--hooks"], { withAri: false });

    expect(result.exitCode).toBe(1);
    expect(report.ok).toBe(false);
    expect(report.targets.find((row) => row.kind === "hooks")?.action).toBe("created");
    expect(report.checks.find((check) => !check.ok)).toEqual({
      detail: "ari is not on PATH, so agents cannot start it",
      hint: "Install ari globally (bun add -g @r5n/ariadne), then run 'ari install' again",
      name: "ari on PATH",
      ok: false,
    });
  });
});
