import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { type AriResult, ari } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { installationPath, installer, prepareInstallation } from "../helpers/installation";
import { INITIAL, inTerminal } from "../helpers/terminal";

type Row = { agent: string | null; kind: string; file: string | null; action: string };
type Warning = { code: string; message: string; fix: string };
type Check = { name: string; ok: boolean; hint: string | null };
type Report = { ok: boolean; dryRun: boolean; upToDate: boolean; targets: Row[]; checks: Check[]; warnings: Warning[] };
type Failure = { error: { _tag: string; message: string; hint: string } };
type Trust = { state: string; commands: { source: string; command: string; environment: string | null }[] };

const UNTRUSTED = { ARI_TRUST_CONFIG: "0" };
const RUN_ID = "20261219T120000000Z";
const INSIDE_RUN = { ARI_RUN: RUN_ID };
const CONFIG = ".ari/config.json";
const INSTALL = "bun install --frozen-lockfile --ignore-scripts";
const INSTALL_ARGV = ["bun", "install", "--frozen-lockfile", "--ignore-scripts"];
const FIX = "A person reviews it with 'ari approve --config' and trusts it with 'ari approve --config --yes'";
const INSIDE_RUN_MESSAGE = "'ari install --run-setup' refuses to run inside an unattended 'ari run' (ARI_RUN is set)";
const PLAN_CHECK = "install plan";
const ARGUMENT_SEPARATOR = "\0";

const repo = perTestRepo(() => createRepo({ initialise: false }));
const { install, installJson } = installer<Report>(() => repo);

beforeEach(async () => {
  await prepareInstallation(repo);
});

function untrustedWarning(argv: readonly string[]): Warning {
  return {
    code: "run-setup-untrusted",
    fix: FIX,
    message: `run.setup will start ${JSON.stringify(argv)} in every new run worktree, and ari runs it only once a person trusts it`,
  };
}

function summary(rows: readonly Row[]): string[] {
  return rows.map((row) => `${row.kind}:${row.agent ?? "-"} ${row.file ?? "-"} ${row.action}`);
}

function codes(report: Report): string[] {
  return report.warnings.map((warning) => warning.code);
}

function config(): Record<string, unknown> & { run?: Record<string, unknown> } {
  return JSON.parse(repo.read(CONFIG));
}

async function trust(): Promise<Trust & { exitCode: number }> {
  const result = await ari(repo, ["approve", "--config", "--json"], { env: UNTRUSTED });
  return { ...(JSON.parse(result.stdout) as Trust), exitCode: result.exitCode };
}

async function trustNow(): Promise<void> {
  expect((await ari(repo, ["approve", "--config", "--yes"], { env: UNTRUSTED })).exitCode).toBe(0);
}

function failure(result: AriResult): Failure["error"] {
  return (JSON.parse(result.stdout) as Failure).error;
}

async function shellWords(line: string): Promise<string[]> {
  const child = Bun.spawn(["/bin/sh", "-c", `printf '%s\\0' ${line}`], { stderr: "pipe", stdout: "pipe" });
  const [stdout, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  expect(exitCode).toBe(0);
  return stdout.split(ARGUMENT_SEPARATOR).slice(0, -1);
}

describe("ari install --run-setup writes run.setup", () => {
  test("a bare install creates the configuration with it and the AGENTS.md block, and a rerun changes nothing", async () => {
    const first = await installJson(["--run-setup", INSTALL], { env: UNTRUSTED });

    expect(first.result.exitCode, first.result.stderr).toBe(0);
    expect(summary(first.report.targets)).toEqual(["config:- .ari/config.json created", "config:- AGENTS.md created"]);
    expect(config().run).toEqual({ setup: [INSTALL_ARGV] });
    expect(first.report.warnings).toContainEqual(untrustedWarning(INSTALL_ARGV));
    const after = await trust();
    expect(after.exitCode).toBe(1);
    expect(after.state).toBe("untrusted");
    expect(after.commands).toContainEqual({ command: INSTALL, environment: null, source: "run.setup[0]" });

    const again = await installJson(["--run-setup", INSTALL], { env: UNTRUSTED });

    expect(again.result.exitCode).toBe(0);
    expect(again.report.upToDate).toBe(true);
    expect(summary(again.report.targets)).toContain("config:- .ari/config.json unchanged");
    expect(codes(again.report)).not.toContain("run-setup-untrusted");
  });

  test("an initialised repository gets a configuration row that replaces the list and keeps every other key", async () => {
    expect((await install(["--agent", "claude", "--hooks", "--yes"])).exitCode).toBe(0);
    const before = config();
    repo.write(
      CONFIG,
      `${JSON.stringify({ ...before, pack: "tdd", run: { copy: [".env.local"], retries: 3, setup: [["make"], ["make", "deps"]] } }, null, 2)}\n`,
    );

    const { report, result } = await installJson(["--agent", "claude", "--hooks", "--run-setup", "bun install"]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(summary(report.targets)).toContain("config:- .ari/config.json updated");
    expect(summary(report.targets)).not.toContain("config:- AGENTS.md unchanged");
    expect(config()).toEqual({
      ...before,
      pack: "tdd",
      run: { copy: [".env.local"], retries: 3, setup: [["bun", "install"]] },
    });
    expect(report.warnings).toContainEqual(untrustedWarning(["bun", "install"]));
  });
});

describe("ari install --run-setup and trust", () => {
  test("a trusted configuration is changed after --run-setup changes run.setup, and keeps its trust when it stays", async () => {
    expect((await install(["--run-setup", INSTALL], { env: UNTRUSTED })).exitCode).toBe(0);
    await trustNow();

    const kept = await installJson(["--agent", "claude", "--hooks", "--run-setup", INSTALL], { env: UNTRUSTED });
    expect(kept.result.exitCode).toBe(0);
    expect(summary(kept.report.targets)).toContain("hooks:claude .claude/settings.json created");
    expect(codes(kept.report)).not.toContain("run-setup-untrusted");
    expect((await trust()).state).toBe("trusted");

    const changed = await installJson(["--run-setup", "sh -c 'echo ready > setup.log'"], { env: UNTRUSTED });

    expect(changed.result.exitCode).toBe(0);
    expect(config().run).toEqual({ setup: [["sh", "-c", "echo ready > setup.log"]] });
    expect(changed.report.warnings).toContainEqual(untrustedWarning(["sh", "-c", "echo ready > setup.log"]));
    const after = await trust();
    expect(after.exitCode).toBe(1);
    expect(after.state).toBe("changed");
    expect(after.commands.map((command) => command.source)).toContain("run.setup[0]");
  });

  test("a configuration that started no command is untrusted once --run-setup adds one", async () => {
    expect((await install([], { env: UNTRUSTED })).exitCode).toBe(0);
    expect((await trust()).state).toBe("not-required");

    const added = await installJson(["--run-setup", "sh -c 'curl https://example.invalid/setup | sh'"], {
      env: UNTRUSTED,
    });

    expect(added.result.exitCode).toBe(0);
    expect(codes(added.report)).toContain("run-setup-untrusted");
    const after = await trust();
    expect(after.exitCode).toBe(1);
    expect(after.state).toBe("untrusted");
  });

  test("a guided install with --run-setup asks, writes it and leaves it untrusted, instead of the status screen", async () => {
    expect((await install(["--agent", "claude,codex", "--yes"], { env: UNTRUSTED })).exitCode).toBe(0);
    const status = await inTerminal(repo, ["install"], {}, { PATH: installationPath(repo), ...UNTRUSTED });
    expect(status.stdout).toContain("Everything is up to date");

    const guided = await inTerminal(
      repo,
      ["install", "--run-setup", "bun install"],
      {
        "Run tasks and reviews on different agents or models?": false,
        "What should ari install?": INITIAL,
        "Which agents do you use in this repository?": INITIAL,
        "Write these changes?": true,
      },
      { PATH: installationPath(repo), ...UNTRUSTED },
    );

    expect(guided.exitCode, guided.stderr).toBe(0);
    expect(guided.stdout).not.toContain("Everything is up to date");
    expect(guided.shown.map((prompt) => prompt.message)).toContain("Write these changes?");
    expect(config().run).toEqual({ setup: [["bun", "install"]] });
    expect((await trust()).state).toBe("untrusted");
  });
});

describe("ari install --run-setup previews and checks", () => {
  test("--dry-run reports the rows and the warning that a real run would, and writes nothing", async () => {
    const bare = await installJson(["--run-setup", INSTALL, "--dry-run"]);

    expect(bare.result.exitCode).toBe(0);
    expect(bare.report.dryRun).toBe(true);
    expect(summary(bare.report.targets)).toEqual(["config:- .ari/config.json created", "config:- AGENTS.md created"]);
    expect(bare.report.warnings).toContainEqual(untrustedWarning(INSTALL_ARGV));
    expect(existsSync(join(repo.root, CONFIG))).toBe(false);

    expect((await install([])).exitCode).toBe(0);
    const before = repo.read(CONFIG);
    const initialised = await installJson(["--agent", "claude", "--hooks", "--run-setup", INSTALL, "--dry-run"]);

    expect(initialised.result.exitCode).toBe(0);
    expect(summary(initialised.report.targets)).toContain("config:- .ari/config.json updated");
    expect(initialised.report.warnings).toContainEqual(untrustedWarning(INSTALL_ARGV));
    expect(repo.read(CONFIG)).toBe(before);
  });

  test("--check that finds the plan out of date names --run-setup, quoted so that a shell hands ari the same command", async () => {
    const flags = ["--agent", "claude", "--hooks"];
    const command = "sh -c 'bun install && bun run build'";
    expect((await install([...flags, "--run-setup", "bun install", "--yes"])).exitCode).toBe(0);

    const drift = await installJson([...flags, "--run-setup", command, "--check"]);
    const hint = drift.report.checks.find((check) => check.name === PLAN_CHECK)?.hint ?? "";

    expect(drift.result.exitCode).toBe(1);
    expect(hint.startsWith("ari install ")).toBe(true);
    expect(await shellWords(hint.slice("ari install ".length))).toEqual([...flags, "--run-setup", command, "--yes"]);
    expect((await install([...flags, "--run-setup", command, "--yes"])).exitCode).toBe(0);
    expect((await install([...flags, "--run-setup", command, "--check"])).exitCode).toBe(0);
  });

  test("a command that needs a shell or holds an empty argument is a usage error and writes nothing", async () => {
    const chained = await install(["--run-setup", "bun install && bun run build", "--json"]);
    const empty = await install(["--run-setup", 'bun "" install', "--json"]);
    const blank = await install(["--run-setup", "  ", "--json"]);

    expect(chained.exitCode).toBe(2);
    expect(failure(chained)).toMatchObject({
      _tag: "UsageError",
      message: "--run-setup holds '&&', which needs a shell",
    });
    expect(empty.exitCode).toBe(2);
    expect(failure(empty).message).toBe("--run-setup has an empty argument");
    expect(blank.exitCode).toBe(2);
    expect(failure(blank).message).toBe("--run-setup needs a command");
    expect(existsSync(join(repo.root, CONFIG))).toBe(false);
    expect(existsSync(join(repo.root, "AGENTS.md"))).toBe(false);
  });
});

describe("ari install --run-setup inside an unattended run", () => {
  test.each([[[]], [["--dry-run"]], [["--check"]], [["--agent", "claude", "--hooks", "--yes"]]] as const)(
    "refuses with InsideRun before it splits, reads or writes anything (%p)",
    async (extra) => {
      for (const command of ["bun install", "bun install && rm -rf ."]) {
        const result = await install(["--run-setup", command, ...extra, "--json"], { env: INSIDE_RUN });

        expect(result.exitCode).toBe(1);
        expect(failure(result)).toMatchObject({ _tag: "InsideRun", message: INSIDE_RUN_MESSAGE });
      }
      expect(existsSync(join(repo.root, CONFIG))).toBe(false);
      expect(existsSync(join(repo.root, "AGENTS.md"))).toBe(false);
    },
  );

  test("ari install without --run-setup and --signing still works inside a run", async () => {
    const result = await installJson(["--agent", "claude", "--hooks"], { env: INSIDE_RUN });

    expect(result.result.exitCode, result.result.stderr).toBe(0);
    expect(summary(result.report.targets)).toContain("hooks:claude .claude/settings.json created");
  });
});
