import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOOK_FILES } from "../fixtures/ari-0.7/hooks";
import { ari, expectOk } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { installationPath, installer, prepareInstallation } from "../helpers/installation";

type Row = { agent: string | null; kind: string; file: string | null; key: string | null; action: string };
type AgentReport = {
  agent: string;
  label: string;
  preset: boolean;
  binary: string | null;
  path: string | null;
  version: string | null;
  support: string;
  hooks: { file: string; events: string[]; installed: boolean };
};
type Report = {
  ok: boolean;
  targets: Row[];
  next: string[];
  agents: AgentReport[];
  gitHooks: { directory: string; manager: string | null; installed: boolean };
  checks: { name: string; detail: string; hint: string | null }[];
};
type Check = { name: string; status: string; detail: string; hint: string | null };

const SETTINGS = ".claude/settings.json";
const KEY = "autoMemoryEnabled";
const RECEIPT = ".git/ari/settings-keys.json";
const INSTALL_AGENTS = ["claude", "codex", "gemini", "cursor", "copilot"];
const EXECUTABLE_MODE = 0o755;
const PACKAGE = join(import.meta.dir, "..", "..");

const repo = perTestRepo(() => createRepo({ initialise: false }));
const { install, installJson } = installer<Report>(() => repo);

beforeEach(async () => {
  await prepareInstallation(repo);
});

function claudeHooks(): string {
  const captured = HOOK_FILES.claude;
  if (captured === undefined) throw new Error("no captured Claude hooks");
  return captured.text;
}

function outdatedClaudeHooks(): string {
  const settings = JSON.parse(claudeHooks()) as { hooks: Record<string, unknown> };
  delete settings.hooks.Stop;
  return `${JSON.stringify(settings, null, 2)}\n`;
}

async function changedFiles(): Promise<string[]> {
  const status = await repo.git("status", "--porcelain", "--untracked-files=all");
  return status
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => line.slice(3))
    .sort();
}

function shim(directory: string, name: string, body: string): void {
  writeFileSync(join(directory, name), `#!/bin/sh\n${body}\n`);
  chmodSync(join(directory, name), EXECUTABLE_MODE);
}

describe("a bare ari install without a terminal", () => {
  test("creates .ari/config.json and the AGENTS.md block, exits 0 and writes nothing else", async () => {
    const { report, result } = await installJson([]);

    expect(result.exitCode).toBe(0);
    expect(report.targets.map((row) => [row.file, row.action])).toEqual([
      [".ari/config.json", "created"],
      ["AGENTS.md", "created"],
    ]);
    expect(await changedFiles()).toEqual([".ari/config.json", "AGENTS.md"]);
    expect(report.next).toEqual(['ari task --new "Describe the first task"', "ari next"]);
  });

  test("--pack sets the default pack, and --init is an unknown option", async () => {
    expect((await install(["--pack", "tdd"])).exitCode).toBe(0);
    expect(JSON.parse(repo.read(".ari/config.json")).pack).toBe("tdd");

    const init = await install(["--init"]);
    expect(init.exitCode).toBe(2);
    expect(init.stderr.toLowerCase()).toContain("unknown option");
  });

  test("leaves outdated Claude hooks, a missing auto memory key, other hooks and git hooks byte for byte", async () => {
    repo.write(SETTINGS, outdatedClaudeHooks());
    repo.write(".codex/hooks.json", '{ "hooks": {} }\n');
    repo.write(".git/hooks/pre-commit", "#!/bin/sh\n# ari:managed\nexec ari scope --staged\n");
    await repo.commitAll("agents");
    const before = [SETTINGS, ".codex/hooks.json", ".git/hooks/pre-commit"].map((file) => repo.read(file));

    const { report, result } = await installJson([]);

    expect(result.exitCode).toBe(0);
    expect(report.targets.map((row) => row.kind)).toEqual(["config", "config"]);
    expect([SETTINGS, ".codex/hooks.json", ".git/hooks/pre-commit"].map((file) => repo.read(file))).toEqual(before);
    expect(existsSync(join(repo.root, RECEIPT))).toBe(false);
  });
});

describe("ari install with layer flags", () => {
  test("--agent claude --hooks refreshes ari's hooks and adds the auto memory key with its receipt", async () => {
    expect((await install([])).exitCode).toBe(0);
    repo.write(SETTINGS, claudeHooks());

    const { report, result } = await installJson(["--agent", "claude", "--hooks"]);

    expect(result.exitCode).toBe(0);
    expect(report.targets.map((row) => [row.kind, row.key, row.action])).toEqual([
      ["hooks", null, "unchanged"],
      ["memory", KEY, "updated"],
    ]);
    expect(JSON.parse(repo.read(SETTINGS))[KEY]).toBe(false);
    expect(JSON.parse(readFileSync(join(repo.root, RECEIPT), "utf8"))).toEqual({ [SETTINGS]: { [KEY]: false } });

    repo.write(SETTINGS, outdatedClaudeHooks());
    const refreshed = await installJson(["--agent", "claude", "--hooks"]);
    expect(refreshed.report.targets.find((row) => row.kind === "hooks")?.action).toBe("updated");
  });

  test("--git-hooks installs the git hooks, and ari uninstall removes hooks with --hooks and --git-hooks", async () => {
    expect((await install(["--agent", "claude", "--hooks", "--git-hooks"])).exitCode).toBe(0);
    expect(existsSync(join(repo.root, ".git/hooks/pre-commit"))).toBe(true);

    expect((await ari(repo, ["uninstall", "--agent", "claude", "--hooks", "--yes"])).exitCode).toBe(0);
    expect(existsSync(join(repo.root, SETTINGS))).toBe(false);
    expect((await ari(repo, ["uninstall", "--git-hooks", "--yes"])).exitCode).toBe(0);
    expect(existsSync(join(repo.root, ".git/hooks/pre-commit"))).toBe(false);
  });
});

describe("the agents and gitHooks of every install report", () => {
  test("a dry run reports each agent's binary, version, support and hooks, and the git hooks, and writes nothing", async () => {
    const { report, result } = await installJson(["--dry-run"]);

    expect(result.exitCode).toBe(0);
    expect(await changedFiles()).toEqual([]);
    expect(report.agents.map((agent) => agent.agent)).toEqual(INSTALL_AGENTS);
    expect(report.agents[0]).toMatchObject({
      agent: "claude",
      binary: "claude",
      hooks: { file: SETTINGS, installed: false },
      label: "Claude Code",
      path: join(repo.parent, "agents", "claude"),
      preset: true,
      support: "verified",
      version: "claude 1.0.0",
    });
    expect(report.agents[0]?.hooks.events).toEqual(expect.arrayContaining(["before-edit", "before-shell", "stop"]));
    expect(report.agents[2]).toMatchObject({ agent: "gemini", binary: null, path: null, version: null });
    expect(report.agents.find((agent) => agent.agent === "copilot")?.preset).toBe(false);
    expect(report.gitHooks).toEqual({ directory: ".git/hooks", installed: false, manager: null });
  });

  test("an applied install reports the hooks it installed", async () => {
    const { report } = await installJson(["--agent", "claude", "--hooks", "--git-hooks"]);

    expect(report.agents.find((agent) => agent.agent === "claude")?.hooks.installed).toBe(true);
    expect(report.agents.find((agent) => agent.agent === "codex")?.hooks.installed).toBe(false);
    expect(report.gitHooks.installed).toBe(true);
  });

  test("names the hook manager that owns the git hooks", async () => {
    repo.write("lefthook.yml", "pre-commit:\n  commands: {}\n");

    const { report } = await installJson(["--dry-run"]);

    expect(report.gitHooks).toMatchObject({ installed: false, manager: expect.stringContaining("lefthook") });
  });

  test("finds versions by running only '<binary> --version', with the base set of variables", async () => {
    const bin = join(repo.parent, "agent-bin");
    const log = join(repo.parent, "detect.log");
    const seen = join(repo.parent, "detect.env");
    mkdirSync(bin);
    shim(bin, "claude", `echo "claude $*" >> '${log}'\nenv | sort > '${seen}'\necho '2.1.400 (Claude Code)'`);
    shim(bin, "codex", `echo "codex $*" >> '${log}'\necho 'not a version' >&2; exit 2`);

    const result = await ari(repo, ["install", "--dry-run", "--json"], {
      env: {
        ANTHROPIC_API_KEY: "anthropic-marker",
        ARI_HIDDEN: "hidden-marker",
        PATH: `${bin}:${installationPath(repo)}`,
      },
    });

    const { agents } = JSON.parse(result.stdout) as Report;
    expect(agents.slice(0, 2)).toEqual([
      expect.objectContaining({ binary: "claude", path: join(bin, "claude"), version: "2.1.400 (Claude Code)" }),
      expect.objectContaining({ binary: "codex", path: join(bin, "codex"), version: null }),
    ]);
    expect(readFileSync(log, "utf8").trim().split("\n").sort()).toEqual(["claude --version", "codex --version"]);
    const names = readFileSync(seen, "utf8")
      .split("\n")
      .map((line) => line.split("=")[0]);
    expect(names).toContain("PATH");
    for (const hidden of ["ANTHROPIC_API_KEY", "ARI_HIDDEN", "NO_COLOR"]) expect(names).not.toContain(hidden);
  });
});

describe("the commands that install, doctor and uninstall name", () => {
  test("doctor's fixes for missing hooks and for auto memory name ari install --agent <name> --hooks", async () => {
    expect((await install(["--agent", "codex", "--hooks"])).exitCode).toBe(0);
    repo.write(SETTINGS, claudeHooks());

    const doctor = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as { checks: Check[] };
    const check = (name: string): Check | undefined => doctor.checks.find((item) => item.name === name);

    expect(check("Claude Code auto memory")?.hint).toBe("ari install --agent claude --hooks");
    expect(check("git hooks")?.hint).toBe("ari install --git-hooks");
    const codex = JSON.parse(repo.read(".codex/hooks.json")) as { hooks: Record<string, unknown> };
    delete codex.hooks.Stop;
    repo.write(".codex/hooks.json", `${JSON.stringify(codex, null, 2)}\n`);
    const outdated = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as { checks: Check[] };
    expect(outdated.checks.find((item) => item.name === "codex hooks")?.hint).toBe("ari install --agent codex --hooks");
  });

  test("install, doctor and uninstall say AGENTS.md block, never ari block", async () => {
    const installed = await install(["--agent", "claude", "--hooks"]);
    const doctor = await ari(repo, ["doctor"]);
    const uninstall = await ari(repo, ["uninstall", "--yes"]);

    expect(installed.stdout).toContain("AGENTS.md block");
    expect(doctor.stdout).toContain("AGENTS.md block");
    expect(uninstall.stdout).toContain("The AGENTS.md block");
    for (const output of [installed.stdout, doctor.stdout, uninstall.stdout]) expect(output).not.toContain("ari block");
  });

  test("the migration step for the auto memory key names ari install --agent claude --hooks", () => {
    for (const file of ["README.md", "docs/reference.md"]) {
      const text = readFileSync(join(PACKAGE, file), "utf8");
      const migration = text.slice(text.indexOf("Migrating from 0.7"));
      expect(migration, file).toContain("ari install --agent claude --hooks");
    }
  });
});

describe("ari agents", () => {
  test("offers list, add and remove", async () => {
    await expectOk(repo, ["install"]);
    const result = await ari(repo, ["agents", "detect"]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('"ari agents detect" was removed');
    expect((await ari(repo, ["agents", "list", "--json"])).exitCode).toBe(0);
  });
});
