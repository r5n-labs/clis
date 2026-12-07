import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SKILLS } from "../../src/services/skills/registry";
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
};

const SETUP_SKILL_NAME = "ariadne-setup";
const EXECUTABLE_MODE = 0o755;
const READ_ONLY = 0o555;
const PROJECT_FILES = [
  ".ari/config.json",
  "AGENTS.md",
  ".claude/settings.json",
  ".codex/hooks.json",
  ".mcp.json",
  ".codex/config.toml",
  ...SKILLS.map((skill) => `.claude/skills/${skill.name}/SKILL.md`),
  ...SKILLS.filter((skill) => skill.name !== SETUP_SKILL_NAME).map((skill) => `.agents/skills/${skill.name}/SKILL.md`),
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
    const { report, result } = await installJson(["--init", "--agent", "claude,codex", "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(report.ok).toBe(true);
    expect(summary(report.targets)).toEqual([
      "config:- .ari/config.json created",
      "config:- AGENTS.md created",
      "hooks:claude .claude/settings.json created",
      "hooks:codex .codex/hooks.json created",
      "mcp:claude .mcp.json created",
      "mcp:codex .codex/config.toml created",
      "skill:claude .claude/skills created",
      "skill:codex .agents/skills created",
      "git:- .git/hooks/pre-commit created",
      "git:- .git/hooks/pre-push created",
    ]);
    expect(report.checks.every((check) => check.ok)).toBe(true);
    expect(report.checks.map((check) => check.name)).toContain("ari mcp serve");
    expect(report.next).toEqual(["ari setup", 'ari new "Describe the first task"', "ari next"]);
    const before = snapshot(PROJECT_FILES);
    expect(Object.values(before).every((text) => text !== null)).toBe(true);

    const again = await installJson(["--agent", "claude,codex", "--yes"]);

    expect(again.result.exitCode).toBe(0);
    expect(again.report.upToDate).toBe(true);
    expect(new Set(again.report.targets.map((row) => row.action))).toEqual(new Set(["unchanged"]));
    expect(snapshot(PROJECT_FILES)).toEqual(before);
  });

  test("installs the person-only skill for Claude Code and no other agent, and counts the skills of each", async () => {
    const { report, result } = await installJson(["--init", "--agent", "claude,codex", "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(existsSync(join(repo.root, `.claude/skills/${SETUP_SKILL_NAME}/SKILL.md`))).toBe(true);
    expect(existsSync(join(repo.root, `.agents/skills/${SETUP_SKILL_NAME}`))).toBe(false);
    const details = Object.fromEntries(
      report.checks.filter((check) => check.name.endsWith(" skill")).map((check) => [check.name, check.detail]),
    );
    expect(details).toEqual({
      "claude skill": ".claude/skills (7 skills)",
      "codex skill": ".agents/skills (6 skills)",
    });
  });

  test("names ari setup as the first next step only when a skill for Claude Code is there", async () => {
    const codex = await installJson(["--init", "--agent", "codex", "--yes"]);
    expect(codex.report.next).toEqual(['ari new "Describe the first task"', "ari next"]);

    const claude = await installJson(["--agent", "claude", "--yes"]);
    expect(claude.report.next).toEqual(["ari setup", 'ari new "Describe the first task"', "ari next"]);

    const planned = await installJson(["--agent", "claude", "--yes", "--dry-run"]);
    expect(planned.report.next).toEqual(['ari new "Describe the first task"', "ari next"]);
  });

  test("--dry-run reports the same plan and writes nothing", async () => {
    const { report, result } = await installJson(["--init", "--agent", "claude,codex", "--yes", "--dry-run"]);

    expect(result.exitCode).toBe(0);
    expect(report.dryRun).toBe(true);
    expect(report.targets.filter((row) => row.action === "created")).toHaveLength(10);
    expect(report.checks).toEqual([]);
    expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(existsSync(join(repo.root, ".git/hooks/pre-commit"))).toBe(false);
  });

  test("prints a plain report without --json", async () => {
    const result = await install(["--init", "--agent", "claude", "--hooks", "--dry-run"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("created    .claude/settings.json");
    expect(result.stdout).toContain("Dry run: nothing was written");
  });

  test("copilot's missing integrations are skipped with a reason, not an error", async () => {
    const { report, result } = await installJson(["--init", "--agent", "copilot", "--yes"]);

    expect(result.exitCode).toBe(0);
    const copilot = report.targets.filter((row) => row.agent === "copilot");
    expect(copilot.map(({ action, kind, reason }) => [kind, action, reason])).toEqual([
      ["hooks", "created", null],
      ["mcp", "skipped", "ari has no MCP server integration for GitHub Copilot CLI"],
      ["skill", "skipped", "ari has no skill integration for GitHub Copilot CLI"],
    ]);
    expect(report.warnings.map((warning) => warning.code)).toContain("agent-not-found");
  });

  test("a git hook manager is reported: --yes skips the git hooks and shows the lines to add", async () => {
    repo.write("lefthook.yml", "pre-commit:\n  commands: {}\n");
    const { report, result } = await installJson(["--init", "--agent", "claude", "--yes"]);

    expect(result.exitCode).toBe(0);
    const git = report.targets.find((row) => row.kind === "git");
    expect(git?.action).toBe("skipped");
    expect(git?.reason).toContain("lefthook (lefthook.yml) manages this repository's git hooks");
    const warning = report.warnings.find((item) => item.code === "git-hooks-managed");
    expect(warning?.fix).toContain("ari-pre-commit:\n      run: ari scope --staged");
  });

  test("names the missing flags and exits 2 instead of asking", async () => {
    const result = await install([]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(
      "ari install needs --init and --agent and --hooks, --mcp, --skills or --git-hooks when it cannot ask",
    );
    expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe("");

    const json = await install(["--agent", "claude", "--json"]);
    expect(json.exitCode).toBe(2);
    expect(JSON.parse(json.stdout).error).toMatchObject({ _tag: "UsageError", exitCode: 2 });
  });

  test("stops at a failure, keeps what is done, lists what did not run and exits 1", async () => {
    repo.write(".ari/config.json", "{}\n");
    mkdirSync(join(repo.root, ".codex"));
    chmodSync(join(repo.root, ".codex"), READ_ONLY);
    const { report, result } = await installJson(["--agent", "claude,codex", "--hooks", "--mcp"]);

    expect(result.exitCode).toBe(1);
    expect(report.ok).toBe(false);
    expect(summary(report.targets)).toEqual([
      "hooks:claude .claude/settings.json created",
      "hooks:codex .codex/hooks.json failed",
      "mcp:claude .mcp.json pending",
      "mcp:codex .codex/config.toml pending",
    ]);
    expect(report.targets.map((row) => row.undo)).toEqual(["ari hooks uninstall --agent claude", null, null, null]);
    expect(report.targets[1]?.hint).toBe("Fix the cause, then run 'ari install' again; it keeps what is already done");
    expect(existsSync(join(repo.root, ".claude/settings.json"))).toBe(true);
  });

  test("a problem found before writing leaves every file alone", async () => {
    repo.write(".ari/config.json", "{}\n");
    const foreign = '{ "mcpServers": { "ari": { "command": "someone-else" } } }\n';
    repo.write(".mcp.json", foreign);
    const { report, result } = await installJson(["--agent", "claude", "--hooks", "--mcp"]);

    expect(result.exitCode).toBe(1);
    expect(summary(report.targets)).toEqual([
      "hooks:claude .claude/settings.json pending",
      "mcp:claude .mcp.json failed",
    ]);
    expect(report.targets[1]?.hint).toBe("Rename or remove mcpServers.ari in .mcp.json, then run the command again");
    expect(existsSync(join(repo.root, ".claude/settings.json"))).toBe(false);
    expect(repo.read(".mcp.json")).toBe(foreign);
  });

  test("a skill that is not ari's stops the install before it writes anything, and names that skill", async () => {
    repo.write(".ari/config.json", "{}\n");
    const foreign = "---\nname: ariadne-review\ndescription: Mine\n---\nMy review notes.\n";
    repo.write(".claude/skills/ariadne-review/SKILL.md", foreign);

    const { report, result } = await installJson(["--agent", "claude", "--hooks", "--skills"]);

    expect(result.exitCode).toBe(1);
    expect(summary(report.targets)).toEqual([
      "hooks:claude .claude/settings.json pending",
      "skill:claude .claude/skills failed",
    ]);
    expect(report.targets[1]?.reason).toContain(
      ".claude/skills/ariadne-review/SKILL.md exists and ari did not write it",
    );
    expect(report.targets[1]?.hint).toContain("ari skills install --agent claude");
    expect(existsSync(join(repo.root, ".claude/settings.json"))).toBe(false);
    expect(existsSync(join(repo.root, ".claude/skills/ariadne/SKILL.md"))).toBe(false);
    expect(repo.read(".claude/skills/ariadne-review/SKILL.md")).toBe(foreign);
  });

  test("writes the routing through config validation, and uninstall gives files back byte for byte", async () => {
    const settings = '{\n  // team settings\n  "permissions": { "allow": ["Bash(make test)"] }\n}\n';
    const servers = '{"mcpServers":{"docs":{"command":"docs-mcp"}}}';
    repo.write(".claude/settings.json", settings);
    repo.write(".mcp.json", servers);
    const { report, result } = await installJson([
      "--init",
      "--agent",
      "claude,codex",
      "--hooks",
      "--mcp",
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

    expect((await ari(repo, ["hooks", "uninstall", "--agent", "claude"])).exitCode).toBe(0);
    expect((await ari(repo, ["mcp", "uninstall", "--agent", "claude"])).exitCode).toBe(0);
    expect(repo.read(".claude/settings.json")).toBe(settings);
    expect(repo.read(".mcp.json")).toBe(servers);
  });

  test("records trust for the configuration that it wrote, and for none that it only extended", async () => {
    const untrusted = { ARI_TRUST_CONFIG: "0" };
    const routing = ["--agent", "claude,codex", "--task-agent", "claude", "--review-agent", "codex", "--yes"];
    const trust = async (): Promise<{ exitCode: number; state: string }> => {
      const result = await ari(repo, ["trust", "--json"], { env: untrusted });
      return { exitCode: result.exitCode, state: JSON.parse(result.stdout).state };
    };

    expect((await installJson(["--init", ...routing], { env: untrusted })).result.exitCode).toBe(0);
    expect(await trust()).toEqual({ exitCode: 0, state: "trusted" });

    repo.write(".ari/config.json", JSON.stringify({ regression: { setup: ["touch ../brought-by-the-repository"] } }));
    await ari(repo, ["trust", "--revoke"], { env: untrusted });
    expect((await installJson(routing, { env: untrusted })).result.exitCode).toBe(0);
    expect(JSON.parse(repo.read(".ari/config.json")).routing.default).toBe("claude");
    expect(await trust()).toEqual({ exitCode: 1, state: "untrusted" });
  });

  test("a settings file that cannot be parsed or read blocks only its own target", async () => {
    repo.write(".claude/settings.json", "{");
    repo.write(".codex/config.toml", '[mcp_servers.other]\ncommand = "x"\n');
    chmodSync(join(repo.root, ".codex/config.toml"), 0o000);
    const { report, result } = await installJson(["--init", "--agent", "claude,codex", "--yes"]);
    chmodSync(join(repo.root, ".codex/config.toml"), 0o644);

    expect(result.exitCode).toBe(0);
    const blocked = report.targets.filter((row) => row.action === "skipped");
    expect(blocked.map((row) => [row.kind, row.agent, row.file])).toEqual([
      ["hooks", "claude", ".claude/settings.json"],
      ["mcp", "codex", ".codex/config.toml"],
    ]);
    expect(blocked[0]?.reason).toContain(".claude/settings.json is not valid JSON");
    expect(blocked[1]?.reason).toContain(".codex/config.toml cannot be read (EACCES)");
    expect(report.targets.find((row) => row.kind === "hooks" && row.agent === "codex")?.action).toBe("created");
    expect(repo.read(".claude/settings.json")).toBe("{");
  });

  test("the self-check fails, with a hint, when agents cannot start ari", async () => {
    const { report, result } = await installJson(["--init", "--agent", "claude", "--mcp"], { withAri: false });

    expect(result.exitCode).toBe(1);
    expect(report.ok).toBe(false);
    expect(report.targets.find((row) => row.kind === "mcp")?.action).toBe("created");
    expect(report.checks.find((check) => !check.ok)).toEqual({
      detail: "ari is not on PATH, so agents cannot start it",
      hint: "Install ari globally (bun add -g @r5n/ariadne), then run 'ari install' again",
      name: "ari on PATH",
      ok: false,
    });
  });
});
