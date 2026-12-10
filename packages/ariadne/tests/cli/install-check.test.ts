import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PREVIOUS_AGENTS_BLOCK } from "../helpers/agents-block";
import { ari } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { installer, prepareInstallation, SETUP } from "../helpers/installation";

type Check = { name: string; ok: boolean; detail: string; hint: string | null };
type Report = {
  ok: boolean;
  check: boolean;
  dryRun: boolean;
  upToDate: boolean;
  targets: { action: string; file: string | null; kind: string }[];
  checks: Check[];
};

let repo: TestRepo;

const { install, installJson } = installer<Report>(() => repo);

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  await prepareInstallation(repo);
});

afterEach(() => {
  repo.dispose();
});

async function untracked(): Promise<string> {
  return repo.git("status", "--porcelain", "--untracked-files=all");
}

describe("ari install --check", () => {
  test("reports an AGENTS.md block written by the previous ari as one that install would update", async () => {
    expect((await install(SETUP)).exitCode).toBe(0);
    const current = repo.read("AGENTS.md");
    repo.write("AGENTS.md", `${PREVIOUS_AGENTS_BLOCK}\n`);

    const { report, result } = await installJson([...SETUP, "--check"]);

    expect(result.exitCode).toBe(1);
    expect(report).toMatchObject({ check: true, ok: false, upToDate: false });
    expect(report.targets.filter((row) => row.action !== "unchanged").map((row) => [row.file, row.action])).toEqual([
      ["AGENTS.md", "updated"],
    ]);
    expect(repo.read("AGENTS.md")).toBe(`${PREVIOUS_AGENTS_BLOCK}\n`);
    expect((await install(SETUP)).exitCode).toBe(0);
    expect(repo.read("AGENTS.md")).toBe(current);
  });

  test("passes on an installed repository, prints doctor-style lines and writes nothing", async () => {
    expect((await install(SETUP)).exitCode).toBe(0);
    const before = await untracked();

    const { report, result } = await installJson([...SETUP, "--check"]);

    expect(result.exitCode).toBe(0);
    expect(report).toMatchObject({ check: true, dryRun: true, ok: true, upToDate: true });
    expect(new Set(report.targets.map((row) => row.action))).toEqual(new Set(["unchanged"]));
    expect(report.checks.some((check) => check.name.includes("mcp") || check.name.includes("skill"))).toBe(false);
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
      hint: "ari install --agent claude,codex --yes",
      ok: false,
    });
    expect(await untracked()).toBe("");
    expect(existsSync(join(repo.root, ".ari"))).toBe(false);

    const text = await install([...SETUP, "--check"]);
    expect(text.exitCode).toBe(1);
    expect(text.stdout).toContain("FAIL  install plan");
    expect(text.stdout).toContain("fix: ari install --agent claude,codex --yes");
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

  test("an installation without the auto memory key is out of date for Claude Code only, until ari install --agent claude --hooks runs", async () => {
    expect((await install(SETUP)).exitCode).toBe(0);
    const settings = JSON.parse(repo.read(".claude/settings.json"));
    delete settings.autoMemoryEnabled;
    repo.write(".claude/settings.json", `${JSON.stringify(settings, null, 2)}\n`);
    const before = repo.read(".claude/settings.json");

    const stale = await installJson([...SETUP, "--check"]);

    expect(stale.result.exitCode).toBe(1);
    expect(stale.report.upToDate).toBe(false);
    expect(
      stale.report.targets.filter((row) => row.action !== "unchanged").map((row) => [row.kind, row.file, row.action]),
    ).toEqual([["memory", ".claude/settings.json", "updated"]]);
    expect(repo.read(".claude/settings.json")).toBe(before);

    expect((await ari(repo, ["install", "--agent", "claude", "--hooks"])).exitCode).toBe(0);
    const current = await installJson([...SETUP, "--check"]);

    expect(current.result.exitCode).toBe(0);
    expect(current.report.upToDate).toBe(true);
  });

  test("fails on a check that does not pass even when nothing would change", async () => {
    expect((await install(SETUP)).exitCode).toBe(0);

    const { report, result } = await installJson([...SETUP, "--check"], { withAri: false });

    expect(result.exitCode).toBe(1);
    expect(report).toMatchObject({ ok: false, upToDate: true });
    expect(report.checks.find((check) => !check.ok)).toMatchObject({ name: "ari on PATH", ok: false });
  });

  test("asks for the same flags as --dry-run when it cannot ask", async () => {
    const dryRun = await install(["--agent", "claude", "--dry-run"]);
    const check = await install(["--agent", "claude", "--check"]);

    expect(check.exitCode).toBe(2);
    expect(dryRun.exitCode).toBe(2);
    expect(check.stderr).toBe(dryRun.stderr);
    expect(check.stderr).toContain("ari install needs --hooks or --git-hooks");
  });
});
