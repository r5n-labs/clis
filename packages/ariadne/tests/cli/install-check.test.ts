import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type AriResult, ari } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";

type Check = { name: string; ok: boolean; detail: string; hint: string | null };
type Report = {
  ok: boolean;
  check: boolean;
  dryRun: boolean;
  upToDate: boolean;
  targets: { action: string; file: string | null; kind: string }[];
  checks: Check[];
};

const EXECUTABLE_MODE = 0o755;
const SETUP = ["--init", "--agent", "claude,codex", "--yes"];

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
  const agents = join(repo.parent, "agents");
  mkdirSync(agents);
  for (const name of ["claude", "codex"]) {
    writeFileSync(join(agents, name), `#!/bin/sh\necho "${name} 1.0.0"\n`);
    chmodSync(join(agents, name), EXECUTABLE_MODE);
  }
  const tools = join(repo.parent, "tools");
  mkdirSync(tools);
  symlinkSync(Bun.which("git") ?? "/usr/bin/git", join(tools, "git"));
});

afterEach(() => {
  repo.dispose();
});

function path(withAri = true): string {
  const bin = withAri ? [join(repo.parent, "bin")] : [];
  return [...bin, join(repo.parent, "agents"), join(repo.parent, "tools"), "/usr/bin", "/bin"].join(":");
}

function install(args: readonly string[], withAri = true): Promise<AriResult> {
  return ari(repo, ["install", ...args], { env: { PATH: path(withAri) } });
}

async function installJson(args: readonly string[], withAri = true): Promise<{ result: AriResult; report: Report }> {
  const result = await install([...args, "--json"], withAri);
  if (result.stdout.length === 0) throw new Error(`ari install printed nothing: ${result.stderr}`);
  return { report: JSON.parse(result.stdout) as Report, result };
}

async function untracked(): Promise<string> {
  return repo.git("status", "--porcelain", "--untracked-files=all");
}

describe("ari install --check", () => {
  test("passes on an installed repository, prints doctor-style lines and writes nothing", async () => {
    expect((await install(SETUP)).exitCode).toBe(0);
    const before = await untracked();

    const { report, result } = await installJson([...SETUP, "--check"]);

    expect(result.exitCode).toBe(0);
    expect(report).toMatchObject({ check: true, dryRun: true, ok: true, upToDate: true });
    expect(new Set(report.targets.map((row) => row.action))).toEqual(new Set(["unchanged"]));
    expect(report.checks.map((check) => check.name)).toContain("ari mcp serve");
    expect(report.checks.every((check) => check.ok)).toBe(true);
    expect(await untracked()).toBe(before);

    const text = await install([...SETUP, "--check"]);
    expect(text.exitCode).toBe(0);
    expect(text.stdout).toContain("ok    ari on PATH");
    expect(text.stdout).toContain("ok    claude hooks");
    expect(text.stdout).toContain("Up to date: nothing would change and every check passed");
  });

  test("fails when the plan is not up to date, names the command that fixes it and writes nothing", async () => {
    const { report, result } = await installJson([...SETUP, "--check"]);

    expect(result.exitCode).toBe(1);
    expect(report).toMatchObject({ check: true, dryRun: true, ok: false, upToDate: false });
    expect(report.targets.some((row) => row.action === "created")).toBe(true);
    expect(report.checks.find((check) => check.name === "install plan")).toMatchObject({
      hint: "ari install --init --agent claude,codex --yes",
      ok: false,
    });
    expect(await untracked()).toBe("");
    expect(existsSync(join(repo.root, ".ari"))).toBe(false);

    const text = await install([...SETUP, "--check"]);
    expect(text.exitCode).toBe(1);
    expect(text.stdout).toContain("FAIL  install plan");
    expect(text.stdout).toContain("fix: ari install --init --agent claude,codex --yes");
    expect(text.stdout).toContain("Not up to date");
  });

  test("fails on a file that drifted after install, and does not repair it", async () => {
    expect((await install(SETUP)).exitCode).toBe(0);
    rmSync(join(repo.root, ".git/hooks/pre-push"));

    const { report, result } = await installJson([...SETUP, "--check"]);

    expect(result.exitCode).toBe(1);
    expect(report.upToDate).toBe(false);
    expect(report.checks.find((check) => check.name === "install plan")?.detail).toContain("git hooks");
    expect(existsSync(join(repo.root, ".git/hooks/pre-push"))).toBe(false);
  });

  test("fails on a check that does not pass even when nothing would change", async () => {
    expect((await install(SETUP)).exitCode).toBe(0);

    const { report, result } = await installJson([...SETUP, "--check"], false);

    expect(result.exitCode).toBe(1);
    expect(report).toMatchObject({ ok: false, upToDate: true });
    expect(report.checks.find((check) => !check.ok)).toMatchObject({ name: "ari on PATH", ok: false });
  });

  test("asks for the same flags as --dry-run when it cannot ask", async () => {
    const dryRun = await install(["--dry-run"]);
    const check = await install(["--check"]);

    expect(check.exitCode).toBe(2);
    expect(dryRun.exitCode).toBe(2);
    expect(check.stderr).toBe(dryRun.stderr);
    expect(check.stderr).toContain("ari install needs --init and --agent and --hooks, --mcp, --skills or --git-hooks");
  });
});
