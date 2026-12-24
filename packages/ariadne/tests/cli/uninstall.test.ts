import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { MCP_PROJECT_BEFORE } from "../fixtures/ari-0.7/mcp";
import { writeFiles, writeLegacy } from "../helpers/ari-0.7";
import { type AriResult, ari } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { installationPath, prepareInstallation, SETUP } from "../helpers/installation";
import { inTerminal } from "../helpers/terminal";
import { ariAtHome } from "../helpers/user-scope";

type Row = {
  agent: string | null;
  kind: string;
  scope: string;
  file: string | null;
  action: string;
  detail: string | null;
  reason: string | null;
  hint: string | null;
};
type Report = {
  root: string | null;
  scope: string;
  dryRun: boolean;
  ok: boolean;
  targets: Row[];
  kept: { what: string; how: string }[];
};

type Doctor = { checks: { name: string; status: string; hint: string | null }[] };

const CONFIRM = "Remove these?";
const TEAM_SETTINGS = '{\n  // team settings\n  "permissions": { "allow": ["Bash(make test)"] }\n}\n';
const TEAM_GEMINI = '{\n  "theme": "dark"\n}\n';
const SKIPPED_BY_ARI = [".git", ".ari", "AGENTS.md"];
const FILE_MODE = 0o777;
const READABLE = 0o644;
const OCTAL = 8;

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  await prepareInstallation(repo);
});

afterEach(() => {
  const sealed = join(repo.root, ".claude/settings.json");
  if (existsSync(sealed)) chmodSync(sealed, READABLE);
  repo.dispose();
});

async function install(args: readonly string[]): Promise<void> {
  const result = await ari(repo, ["install", ...args], { env: { PATH: installationPath(repo) } });
  if (result.exitCode !== 0) throw new Error(`ari install failed: ${result.stderr}${result.stdout}`);
}

async function uninstallJson(args: readonly string[], cwd?: string): Promise<{ result: AriResult; report: Report }> {
  const result = await ariAtHome(repo, ["uninstall", ...args, "--json"], { cwd });
  if (result.stdout.length === 0) throw new Error(`ari uninstall printed nothing: ${result.stderr}`);
  return { report: JSON.parse(result.stdout) as Report, result };
}

function tree(base: string, skip: readonly string[] = []): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (directory: string): void => {
    for (const name of readdirSync(directory)) {
      const path = join(directory, name);
      const shown = relative(base, path);
      if (skip.some((prefix) => shown === prefix)) continue;
      if (statSync(path).isDirectory()) walk(path);
      else files[shown] = `${readFileSync(path, "utf8")}\n${(statSync(path).mode & FILE_MODE).toString(OCTAL)}`;
    }
  };
  walk(base);
  return files;
}

function everything(): Record<string, Record<string, string>> {
  return {
    ari: existsSync(join(repo.root, ".git/ari")) ? tree(join(repo.root, ".git/ari")) : {},
    hooks: tree(join(repo.root, ".git/hooks")),
    home: existsSync(join(repo.parent, "home")) ? tree(join(repo.parent, "home")) : {},
    work: tree(repo.root, SKIPPED_BY_ARI),
  };
}

async function installWithLegacy(): Promise<void> {
  await install(SETUP);
  writeLegacy(repo, "project");
}

function summary(rows: readonly Row[]): string[] {
  return rows.map((row) => `${row.kind}:${row.agent ?? "-"} ${row.file ?? "-"} ${row.action}`);
}

const SHARED_SKILLS = [
  "ariadne",
  "ariadne-design",
  "ariadne-contract",
  "ariadne-implement",
  "ariadne-review",
  "ariadne-memory",
];
const CLAUDE_SKILLS = [...SHARED_SKILLS, "ariadne-setup"];

function skillRows(agent: string, directory: string, names: readonly string[]): string[] {
  return names.map((name) => `skill:${agent} ${directory}/${name} removed`);
}

describe("ari uninstall", () => {
  test("gives every file back as it was, removes what ari created and keeps what is not ari's", async () => {
    repo.write(".claude/settings.json", TEAM_SETTINGS);
    writeFiles(repo.root, MCP_PROJECT_BEFORE);
    await repo.commitAll("team files");
    const before = everything();
    await installWithLegacy();
    expect(repo.read(".claude/settings.json")).not.toBe(TEAM_SETTINGS);

    const { report, result } = await uninstallJson(["--yes"]);

    expect(result.exitCode).toBe(0);
    expect(report).toMatchObject({ dryRun: false, ok: true, root: repo.root, scope: "project" });
    expect(summary(report.targets)).toEqual([
      "git:- .git/hooks/pre-commit removed",
      "git:- .git/hooks/pre-push removed",
      ...skillRows("cursor", ".cursor/skills", SHARED_SKILLS),
      ...skillRows("gemini", ".gemini/skills", SHARED_SKILLS),
      ...skillRows("codex", ".agents/skills", SHARED_SKILLS),
      ...skillRows("claude", ".claude/skills", CLAUDE_SKILLS),
      "mcp:cursor .cursor/mcp.json removed",
      "mcp:gemini .gemini/settings.json restored",
      "mcp:codex .codex/config.toml removed",
      "mcp:claude .mcp.json restored",
      "hooks:codex .codex/hooks.json removed",
      "hooks:claude .claude/settings.json restored",
      "memory:claude .claude/settings.json removed",
    ]);
    expect(report.targets.filter((row) => row.action === "restored").map((row) => row.detail)).toEqual([
      "as it was before the install, byte for byte",
      "as it was before the install, byte for byte",
      "as it was before the install, byte for byte",
    ]);
    expect(repo.read(".claude/settings.json")).toBe(TEAM_SETTINGS);
    for (const [file, text] of Object.entries(MCP_PROJECT_BEFORE)) expect(repo.read(file)).toBe(text);
    expect(everything().work).toEqual(before.work);
    expect(everything().hooks).toEqual(before.hooks);
    expect(existsSync(join(repo.root, ".ari/config.json"))).toBe(true);
    expect(repo.read("AGENTS.md")).toContain("<!-- ari:begin -->");
    expect(report.kept.map((item) => item.what)).toEqual([
      ".ari/: tasks, knowledge, configuration and routing, packs",
      "The AGENTS.md block",
      "Journals, the active-task pointer and the sleep ledger under the git directory",
      "The trust record for this repository on this machine",
    ]);
  });

  test("keeps an edit made after the install and removes only ari's entries", async () => {
    await installWithLegacy();
    repo.write(".claude/settings.json", repo.read(".claude/settings.json").replace("{\n", '{\n  "model": "opus",\n'));
    repo.write(".mcp.json", repo.read(".mcp.json").replace('"mcpServers"', '"theme": "dark", "mcpServers"'));

    const { report, result } = await uninstallJson(["--agent", "claude", "--yes"]);

    expect(result.exitCode).toBe(0);
    const restored = report.targets.filter((row) => row.action === "restored");
    expect(restored.map((row) => row.file)).toEqual([".mcp.json", ".claude/settings.json"]);
    expect(restored.every((row) => row.detail?.includes("your edits stay"))).toBe(true);
    expect(JSON.parse(repo.read(".claude/settings.json"))).toEqual({ model: "opus" });
    expect(JSON.parse(repo.read(".mcp.json"))).toEqual({
      mcpServers: { docs: { args: ["--stdio"], command: "docs-server" } },
      theme: "dark",
    });
  });

  test("--dry-run reports what the real run does and writes nothing, even where two layers share a file", async () => {
    repo.write(".gemini/settings.json", TEAM_GEMINI);
    await repo.commitAll("gemini settings");
    await install(["--agent", "gemini", "--hooks", "--yes"]);
    const hooked = repo.read(".gemini/settings.json");
    writeLegacy(repo, "project", { skills: false });
    repo.write(
      ".gemini/settings.json",
      hooked.replace(/\n}\n$/, ',\n  "mcpServers": { "ari": { "command": "ari", "args": ["mcp", "serve"] } }\n}\n'),
    );
    for (const file of [".mcp.json", ".codex/config.toml", ".cursor/mcp.json"]) rmFile(file);
    const installed = repo.read(".gemini/settings.json");
    expect(installed).not.toBe(TEAM_GEMINI);
    const before = everything();

    const preview = await uninstallJson(["--dry-run"]);

    expect(preview.result.exitCode).toBe(0);
    expect(preview.report.dryRun).toBe(true);
    expect(everything()).toEqual(before);
    expect(repo.read(".gemini/settings.json")).toBe(installed);

    const real = await uninstallJson(["--yes"]);

    expect(summary(real.report.targets)).toEqual([
      "mcp:cursor .cursor/mcp.json unchanged",
      "mcp:gemini .gemini/settings.json restored",
      "mcp:codex .codex/config.toml unchanged",
      "mcp:claude .mcp.json unchanged",
      "hooks:gemini .gemini/settings.json restored",
    ]);
    expect(summary(preview.report.targets)).toEqual(summary(real.report.targets));
    expect(preview.report.targets.map((row) => row.detail)).toEqual(real.report.targets.map((row) => row.detail));
    expect(JSON.parse(repo.read(".gemini/settings.json"))).toEqual(JSON.parse(TEAM_GEMINI));
  });

  test("prints planned verbs for a dry run and the kept list, in plain text", async () => {
    await installWithLegacy();

    const result = await ari(repo, ["uninstall", "--dry-run"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("restore    .mcp.json");
    expect(result.stdout).toContain("remove     .codex/hooks.json");
    expect(result.stdout).toContain("Dry run: nothing was written");
    expect(result.stdout).toContain("Kept");
    expect(result.stdout).toContain("Run 'ari approve --config --revoke' in this repository");
    expect(existsSync(join(repo.root, ".mcp.json"))).toBe(true);
  });
});

describe("ari uninstall without a terminal", () => {
  test("needs --yes or --dry-run, exits 2 and changes nothing", async () => {
    await install(SETUP);
    const before = everything();

    const result = await ari(repo, ["uninstall"]);
    const json = await ari(repo, ["uninstall", "--json"]);

    expect(result.exitCode).toBe(2);
    expect(json.exitCode).toBe(2);
    expect(result.stderr).toContain("ari uninstall needs --yes or --dry-run when it cannot ask");
    expect(result.stderr).toContain("ari uninstall --dry-run");
    expect(everything()).toEqual(before);
  });

  test("rejects an unknown agent and the repository-only kinds at user scope", async () => {
    const agent = await ari(repo, ["uninstall", "--agent", "vim", "--yes"]);
    const scope = await ari(repo, ["uninstall", "--scope", "user", "--git-hooks", "--yes"]);
    const unknown = await ari(repo, ["uninstall", "--scope", "everywhere", "--yes"]);

    expect([agent.exitCode, scope.exitCode, unknown.exitCode]).toEqual([2, 2, 2]);
    expect(agent.stderr).toContain('ari uninstall has no agent "vim"');
    expect(scope.stderr).toContain("--git-hooks belongs to a repository");
  });

  test("says that there is nothing to remove, in a repository where ari installed nothing", async () => {
    expect((await ari(repo, ["install"])).exitCode).toBe(0);

    const { report, result } = await uninstallJson(["--yes"]);
    const text = await ari(repo, ["uninstall", "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(report).toMatchObject({ ok: true, targets: [] });
    expect(text.stdout.trim()).toBe("Nothing to remove");
  });
});

describe("ari uninstall selections", () => {
  test("--agent removes that agent's layers and leaves the other agent and the git hooks", async () => {
    await installWithLegacy();

    const { report } = await uninstallJson(["--agent", "claude", "--yes"]);

    expect(summary(report.targets)).toEqual([
      ...skillRows("claude", ".claude/skills", CLAUDE_SKILLS),
      "mcp:claude .mcp.json restored",
      "hooks:claude .claude/settings.json removed",
      "memory:claude .claude/settings.json removed",
    ]);
    expect(existsSync(join(repo.root, ".codex/hooks.json"))).toBe(true);
    expect(existsSync(join(repo.root, ".git/hooks/pre-push"))).toBe(true);
  });

  test("kind flags select kinds, and --git-hooks alone removes only the git hooks", async () => {
    await installWithLegacy();

    const git = await uninstallJson(["--git-hooks", "--yes"]);
    const mcp = await uninstallJson(["--mcp", "--yes"]);

    expect(summary(git.report.targets)).toEqual([
      "git:- .git/hooks/pre-commit removed",
      "git:- .git/hooks/pre-push removed",
    ]);
    expect(summary(mcp.report.targets)).toEqual([
      "mcp:cursor .cursor/mcp.json removed",
      "mcp:gemini .gemini/settings.json restored",
      "mcp:codex .codex/config.toml removed",
      "mcp:claude .mcp.json restored",
    ]);
    expect(existsSync(join(repo.root, ".claude/settings.json"))).toBe(true);
    expect(existsSync(join(repo.root, ".agents/skills/ariadne/SKILL.md"))).toBe(true);
  });

  test("a named agent with nothing installed is reported as unchanged", async () => {
    await install(SETUP);

    const { report, result } = await uninstallJson(["--agent", "gemini", "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(summary(report.targets)).toEqual([
      "skill:gemini .gemini/skills unchanged",
      "mcp:gemini .gemini/settings.json unchanged",
      "hooks:gemini .gemini/settings.json unchanged",
    ]);
  });

  test("removes the skills ari 0.7 wrote, keeps a skill of someone else's in the same directory, and says what it did", async () => {
    await installWithLegacy();
    const own = "---\nname: team-style\ndescription: The team's style guide\n---\nKeep functions short.\n";
    repo.write(".claude/skills/team-style/SKILL.md", own);
    repo.write(
      ".claude/skills/ariadne-review/SKILL.md",
      `${repo.read(".claude/skills/ariadne-review/SKILL.md")}\nedited\n`,
    );

    const { report } = await uninstallJson(["--agent", "claude", "--skills", "--yes"]);

    expect(summary(report.targets)).toEqual(skillRows("claude", ".claude/skills", CLAUDE_SKILLS));
    expect(repo.read(".claude/skills/team-style/SKILL.md")).toBe(own);
    expect(readdirSync(join(repo.root, ".claude/skills"))).toEqual(["team-style"]);
    expect(existsSync(join(repo.root, ".agents/skills/ariadne-design/SKILL.md"))).toBe(true);
  });

  test("removes ari 0.7's person-only skill with the others, edited or not, and leaves the other agent's skills alone", async () => {
    await installWithLegacy();
    const setup = ".claude/skills/ariadne-setup/SKILL.md";
    expect(existsSync(join(repo.root, setup))).toBe(true);
    repo.write(setup, `${repo.read(setup)}\nedited\n`);

    const codex = await uninstallJson(["--agent", "codex", "--skills", "--yes"]);

    expect(summary(codex.report.targets)).toEqual(skillRows("codex", ".agents/skills", SHARED_SKILLS));
    expect(existsSync(join(repo.root, ".agents"))).toBe(false);
    expect(existsSync(join(repo.root, setup))).toBe(true);
    expect(readdirSync(join(repo.root, ".claude/skills"))).toHaveLength(7);

    const claude = await uninstallJson(["--agent", "claude", "--skills", "--yes"]);

    expect(summary(claude.report.targets)).toEqual(skillRows("claude", ".claude/skills", CLAUDE_SKILLS));
    expect(existsSync(join(repo.root, ".claude/skills"))).toBe(false);
  });

  test("drops the receipt of a file that is already gone, so it cannot misdirect a later restore", async () => {
    await installWithLegacy();
    const store = join(repo.root, ".git/ari/mcp.json");
    expect(Object.keys(JSON.parse(readFileSync(store, "utf8")))).toContain(".mcp.json");
    rmFile(".mcp.json");

    const { report } = await uninstallJson(["--agent", "claude", "--mcp", "--yes"]);

    expect(summary(report.targets)).toEqual(["mcp:claude .mcp.json unchanged"]);
    expect(Object.keys(JSON.parse(readFileSync(store, "utf8")))).not.toContain(".mcp.json");
  });
});

describe("ari uninstall and receipts of files that lost ari's entries", () => {
  test("a bare uninstall drops the hook receipt of a settings file that is gone, and doctor stops warning", async () => {
    await install(["--agent", "claude", "--hooks"]);
    const store = join(repo.root, ".git/ari/hooks.json");
    expect(Object.keys(JSON.parse(readFileSync(store, "utf8")))).toContain(".claude/settings.json");
    rmFile(".claude/settings.json");
    const before = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as Doctor;
    expect(before.checks.find((check) => check.name === "receipts")).toMatchObject({
      hint: "ari uninstall --agent claude --hooks --yes",
      status: "warn",
    });

    const { report } = await uninstallJson(["--yes"]);

    expect(summary(report.targets)).toContain("hooks:claude .claude/settings.json unchanged");
    expect(Object.keys(JSON.parse(readFileSync(store, "utf8")))).not.toContain(".claude/settings.json");
    const after = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as Doctor;
    expect(after.checks.find((check) => check.name === "receipts")).toMatchObject({ status: "ok" });
  });
});

describe("ari uninstall and a file it cannot handle", () => {
  test("reports the file, its hint and exit 1, and still removes everything else", async () => {
    await installWithLegacy();
    repo.write(".claude/settings.json", "{");

    const { report, result } = await uninstallJson(["--yes"]);

    expect(result.exitCode).toBe(1);
    expect(report.ok).toBe(false);
    const failed = report.targets.filter((row) => row.action === "failed");
    expect(failed.map((row) => [row.kind, row.agent, row.file])).toEqual([
      ["hooks", "claude", ".claude/settings.json"],
    ]);
    expect(failed[0]?.reason).toContain(".claude/settings.json is not valid JSON");
    expect(failed[0]?.hint).toBe("Fix .claude/settings.json, then run the command again");
    expect(repo.read(".claude/settings.json")).toBe("{");
    expect(existsSync(join(repo.root, ".cursor/mcp.json"))).toBe(false);
    expect(existsSync(join(repo.root, ".git/hooks/pre-commit"))).toBe(false);
  });
});

describe("ari uninstall in a terminal", () => {
  test("shows the plan, asks once and removes", async () => {
    await installWithLegacy();

    const session = await inTerminal(repo, ["uninstall"], { [CONFIRM]: true });

    expect(session.exitCode).toBe(0);
    expect(session.shown.map((prompt) => prompt.message)).toEqual([CONFIRM]);
    expect(session.stdout).toContain("remove");
    expect(existsSync(join(repo.root, ".cursor/mcp.json"))).toBe(false);
    expect(existsSync(join(repo.root, ".git/hooks/pre-push"))).toBe(false);
  });

  test("cancelling at the question writes nothing and says so", async () => {
    await install(SETUP);
    const before = everything();

    const session = await inTerminal(repo, ["uninstall"], { [CONFIRM]: "<cancel>" });

    expect(session.exitCode).toBe(0);
    expect(session.stdout).toContain("Cancelled, nothing changed");
    expect(everything()).toEqual(before);
  });

  test("--yes asks nothing, and a repository with nothing installed asks nothing either", async () => {
    await installWithLegacy();

    const first = await inTerminal(repo, ["uninstall", "--yes"], {});
    const second = await inTerminal(repo, ["uninstall"], {});

    expect(first.shown).toEqual([]);
    expect(first.exitCode).toBe(0);
    expect(existsSync(join(repo.root, ".cursor/mcp.json"))).toBe(false);
    expect(second.shown).toEqual([]);
    expect(second.stdout).toContain("Nothing to remove");
  });
});

describe("ari uninstall --scope user", () => {
  test("works outside a repository and touches only the home directory", async () => {
    const outside = join(repo.parent, "outside");
    mkdirSync(outside);
    const home = join(repo.parent, "home");
    await installWithLegacy();
    writeLegacy(repo, "user");
    expect(existsSync(join(home, ".codex/config.toml"))).toBe(true);

    const { report, result } = await uninstallJson(["--scope", "user", "--agent", "codex", "--yes"], outside);

    expect(result.exitCode).toBe(0);
    expect(report).toMatchObject({ ok: true, root: null, scope: "user" });
    expect(summary(report.targets)).toEqual([
      ...skillRows("codex", "~/.agents/skills", SHARED_SKILLS),
      "mcp:codex ~/.codex/config.toml restored",
    ]);
    expect(repo.read(".codex/config.toml")).toContain("mcp_servers.ari");
    expect(readFileSync(join(home, ".codex/config.toml"), "utf8")).toBe('model = "o3"\n');
    expect(existsSync(join(home, ".agents/skills/ariadne/SKILL.md"))).toBe(false);
    expect(existsSync(join(home, ".claude/skills/ariadne/SKILL.md"))).toBe(true);
    expect(existsSync(join(repo.root, ".mcp.json"))).toBe(true);
    expect(report.kept.map((item) => item.what).join("\n")).toContain("~/.ari");
  });

  test("names Claude Code's own command for a user-scope MCP server that ari does not write", async () => {
    const { report } = await uninstallJson(["--scope", "user", "--agent", "claude", "--yes"], join(repo.parent));

    expect(summary(report.targets)).toEqual(["skill:claude ~/.claude/skills unchanged", "mcp:claude - skipped"]);
    expect(report.targets[1]?.reason).toContain("claude mcp remove --scope user ari");
  });
});

function rmFile(file: string): void {
  Bun.spawnSync(["rm", join(repo.root, file)]);
}
