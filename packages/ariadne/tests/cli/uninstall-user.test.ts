import { describe, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { userHooksInText } from "../../src/services/hooks/user-hooks";
import { readUserManifest } from "../../src/services/install/user-manifest";
import { USER_SKILL_TEXT } from "../../src/services/install/user-skill";
import { writeLegacy } from "../helpers/ari-0.7";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import {
  homeFiles,
  type UserScope,
  userInstallJson,
  userRunJson,
  userScope,
  writeHomeFile,
} from "../helpers/user-scope";

type Row = { kind: string; agent: string | null; file: string | null; action: string; reason: string | null };
type Report = { ok: boolean; scope: string; targets: Row[] };
type InstallRow = { id: string; action: string; undo: string | null };
type InstallReport = { ok: boolean; targets: InstallRow[] };
type Failure = { error: { _tag: string } };

const CLAUDE_SETTINGS = ".claude/settings.json";
const CODEX_HOOKS = ".codex/hooks.json";
const CLAUDE_SKILL = ".claude/skills/ari/SKILL.md";
const AGENTS_SKILL = ".agents/skills/ari/SKILL.md";
const MANIFEST = ".ari/user-install.json";
const RECEIPTS = ".ari/receipts/";
const TERMINAL = { terminal: true };
const UNINSTALL = ["uninstall", "--scope", "user"];
const PERSONAL_SETTINGS = ["{", "  // mine", '  "model": "opus"', "}", ""].join("\n");

const repo = perTestRepo(() => createRepo({ initialise: false }));

async function installed(scope: UserScope, args: readonly string[] = []): Promise<InstallReport> {
  const { report, result } = await userInstallJson<InstallReport>(repo, scope, [...args, "--yes"], TERMINAL);
  if (result.exitCode !== 0) throw new Error(`ari install --scope user failed: ${result.stderr}${result.stdout}`);
  return report;
}

async function uninstall(args: readonly string[]): Promise<{ exitCode: number; report: Report }> {
  const { report, result } = await userRunJson<Report>(repo, scopeOf(), [...UNINSTALL, ...args], TERMINAL);
  return { exitCode: result.exitCode, report };
}

let current: UserScope | null = null;

function scopeOf(): UserScope {
  if (current === null) throw new Error("No user scope fixture");
  return current;
}

function fixture(agents?: readonly string[]): UserScope {
  current = userScope(repo, agents);
  return current;
}

function summary(rows: readonly Row[]): string[] {
  return rows.map((row) => `${row.kind}:${row.agent ?? "-"} ${row.file ?? "-"} ${row.action}`);
}

function withoutReceipts(files: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(files).filter(([file]) => !file.startsWith(RECEIPTS)));
}

function receipts(scope: UserScope, store: string): Record<string, unknown> {
  const path = join(scope.home, RECEIPTS, store);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>) : {};
}

async function previewThenRun(args: readonly string[]): Promise<Report> {
  const scope = scopeOf();
  const before = homeFiles(scope.home);
  const preview = await uninstall([...args, "--dry-run"]);
  expect(homeFiles(scope.home)).toEqual(before);
  const real = await uninstall([...args, "--yes"]);
  expect(real.exitCode).toBe(0);
  expect(summary(real.report.targets)).toEqual(summary(preview.report.targets));
  return real.report;
}

describe("ari uninstall --scope user after ari install --scope user", () => {
  test("gives the home directory back byte for byte outside git and drops the receipts and the manifest", async () => {
    const scope = fixture();
    writeHomeFile(scope, CLAUDE_SETTINGS, PERSONAL_SETTINGS);
    const before = homeFiles(scope.home);
    await installed(scope);

    const { exitCode, report } = await uninstall(["--yes"]);

    expect(exitCode).toBe(0);
    expect(report).toMatchObject({ ok: true, scope: "user" });
    expect(summary(report.targets)).toEqual([
      `user-skill:- ~/${CLAUDE_SKILL} removed`,
      `user-skill:- ~/${AGENTS_SKILL} removed`,
      `hooks:codex ~/${CODEX_HOOKS} removed`,
      `hooks:claude ~/${CLAUDE_SETTINGS} restored`,
      `manifest:- ~/${MANIFEST} removed`,
    ]);
    expect(withoutReceipts(homeFiles(scope.home))).toEqual(before);
    expect(receipts(scope, "user-hooks.json")).toEqual({});
    expect(receipts(scope, "user-skills.json")).toEqual({});
    expect(existsSync(join(scope.home, ".claude/skills/ari"))).toBe(false);
    expect(existsSync(join(scope.home, ".agents/skills/ari"))).toBe(false);
  });

  test("keeps what changed after the install", async () => {
    const scope = fixture();
    const dotfile = writeHomeFile(scope, "dotfiles/codex.json", '{\n  "keep": true\n}\n');
    mkdirSync(join(scope.home, ".codex"));
    symlinkSync(dotfile, join(scope.home, CODEX_HOOKS));
    await installed(scope);
    const settings = join(scope.home, CLAUDE_SETTINGS);
    writeHomeFile(scope, CLAUDE_SETTINGS, readFileSync(settings, "utf8").replace("{\n", '{\n  "theme": "dark",\n'));
    const edited = `${USER_SKILL_TEXT}\nMy own line.\n`;
    writeHomeFile(scope, CLAUDE_SKILL, edited);
    writeHomeFile(scope, AGENTS_SKILL, "# mine\n");

    const { report } = await uninstall(["--yes"]);

    const rows = new Map(report.targets.map((row) => [row.file, row]));
    expect(rows.get(`~/${CLAUDE_SKILL}`)).toMatchObject({ action: "skipped" });
    expect(rows.get(`~/${CLAUDE_SKILL}`)?.reason).toContain("changed after ari wrote it");
    expect(rows.get(`~/${AGENTS_SKILL}`)).toMatchObject({ action: "skipped" });
    expect(rows.get(`~/${AGENTS_SKILL}`)?.reason).toContain("no longer holds ari's marker");
    expect(readFileSync(join(scope.home, CLAUDE_SKILL), "utf8")).toBe(edited);
    expect(readFileSync(join(scope.home, AGENTS_SKILL), "utf8")).toBe("# mine\n");
    expect(Object.keys(receipts(scope, "user-skills.json"))).toEqual([join(scope.home, CLAUDE_SKILL)]);
    const kept = readFileSync(settings, "utf8");
    expect(kept).toContain('"theme": "dark"');
    expect(userHooksInText("claude", kept)).toBe(false);
    expect(lstatSync(join(scope.home, CODEX_HOOKS)).isSymbolicLink()).toBe(true);
    expect(readFileSync(dotfile, "utf8")).toBe('{\n  "keep": true\n}\n');
    expect(readUserManifest({ HOME: scope.home })).toMatchObject({ agents: [], skills: ["claude"] });
  });

  test("never lists a SKILL.md that ari did not write, as a file or as a link", async () => {
    const scope = fixture();
    await installed(scope, ["--hooks"]);
    writeHomeFile(scope, CLAUDE_SKILL, "# mine\n");
    const dotfile = writeHomeFile(scope, "dotfiles/SKILL.md", "# also mine\n");
    mkdirSync(join(scope.home, ".agents/skills/ari"), { recursive: true });
    symlinkSync(dotfile, join(scope.home, AGENTS_SKILL));

    const { report } = await uninstall(["--yes"]);

    expect(report.targets.some((row) => row.kind === "user-skill")).toBe(false);
    expect(readFileSync(join(scope.home, CLAUDE_SKILL), "utf8")).toBe("# mine\n");
    expect(lstatSync(join(scope.home, AGENTS_SKILL)).isSymbolicLink()).toBe(true);
    expect(readFileSync(dotfile, "utf8")).toBe("# also mine\n");
  });

  test("a skill it cannot read fails and stays in the manifest, and a broken file ari never wrote does not", async () => {
    const scope = fixture();
    await installed(scope);
    rmSync(join(scope.home, CLAUDE_SKILL));
    mkdirSync(join(scope.home, CLAUDE_SKILL));
    writeHomeFile(scope, ".gemini/settings.json", "{ not json\n");

    const { exitCode, report } = await uninstall(["--yes"]);

    expect(exitCode).toBe(1);
    const rows = new Map(report.targets.map((row) => [`${row.kind}:${row.agent ?? row.file}`, row.action]));
    expect(rows.get(`user-skill:~/${CLAUDE_SKILL}`)).toBe("failed");
    expect(rows.get(`user-skill:~/${AGENTS_SKILL}`)).toBe("removed");
    expect(rows.get("hooks:gemini")).toBe("failed");
    expect(rows.get(`manifest:~/${MANIFEST}`)).toBe("restored");
    expect(readUserManifest({ HOME: scope.home })).toMatchObject({ agents: [], skills: ["claude"] });
    expect(readFileSync(join(scope.home, ".gemini/settings.json"), "utf8")).toBe("{ not json\n");
  });

  test("--hooks, --skills and --agent remove their own part and keep the manifest in step", async () => {
    const scope = fixture();
    await installed(scope);

    const codex = await uninstall(["--agent", "codex", "--yes"]);

    expect(summary(codex.report.targets)).toEqual([
      `user-skill:- ~/${AGENTS_SKILL} removed`,
      `hooks:codex ~/${CODEX_HOOKS} removed`,
      "skill:codex ~/.agents/skills unchanged",
      "mcp:codex ~/.codex/config.toml unchanged",
      `manifest:- ~/${MANIFEST} restored`,
    ]);
    expect(readUserManifest({ HOME: scope.home })).toMatchObject({ agents: ["claude"], skills: ["claude"] });

    const hooks = await uninstall(["--hooks", "--yes"]);

    expect(summary(hooks.report.targets)).toEqual([
      `hooks:claude ~/${CLAUDE_SETTINGS} removed`,
      `manifest:- ~/${MANIFEST} restored`,
    ]);
    expect(readFileSync(join(scope.home, CLAUDE_SKILL), "utf8")).toBe(USER_SKILL_TEXT);
    expect(readUserManifest({ HOME: scope.home })).toMatchObject({ agents: [], skills: ["claude"] });

    const skills = await uninstall(["--skills", "--yes"]);

    expect(summary(skills.report.targets)).toEqual([
      `user-skill:- ~/${CLAUDE_SKILL} removed`,
      `manifest:- ~/${MANIFEST} removed`,
    ]);
    expect(existsSync(join(scope.home, MANIFEST))).toBe(false);
  });

  test.each([
    ["Claude Code's", CLAUDE_SKILL, AGENTS_SKILL],
    ["the agents'", AGENTS_SKILL, CLAUDE_SKILL],
  ])("a dry run gives the rows of the real run when %s SKILL.md links to the other", async (_name, link, file) => {
    const scope = fixture();
    await installed(scope);
    rmSync(join(scope.home, link));
    symlinkSync(join(scope.home, file), join(scope.home, link));

    const report = await previewThenRun([]);

    expect(report.targets.filter((row) => row.kind === "user-skill").map((row) => row.action)).toEqual([
      "removed",
      "removed",
    ]);
    expect(existsSync(join(scope.home, ".claude/skills/ari"))).toBe(false);
    expect(existsSync(join(scope.home, ".agents/skills/ari"))).toBe(false);
    expect(existsSync(join(scope.home, MANIFEST))).toBe(false);
  });

  test("a dry run gives the rows of the real run with a linked ~/.gemini that also holds ari 0.7's MCP entry", async () => {
    const scope = fixture([]);
    writeLegacy(repo, "user", { skills: false });
    const elsewhere = join(repo.parent, "elsewhere-gemini");
    renameSync(join(scope.home, ".gemini"), elsewhere);
    symlinkSync(elsewhere, join(scope.home, ".gemini"));
    await installed(scope, ["--agent", "gemini", "--hooks"]);

    const report = await previewThenRun([]);

    expect(report.ok).toBe(true);
    expect(report.targets.find((row) => row.kind === "hooks")).toMatchObject({ action: "restored", agent: "gemini" });
    expect(existsSync(join(elsewhere, "settings.json"))).toBe(false);
  });

  test("refuses --git-hooks and an unattended run, and changes nothing", async () => {
    const scope = fixture();
    await installed(scope);
    const before = homeFiles(scope.home);

    const git = await userRunJson<Failure>(repo, scope, [...UNINSTALL, "--git-hooks", "--yes"]);
    const inside = await userRunJson<Failure>(repo, scope, [...UNINSTALL, "--yes"], { env: { ARI_RUN: "run-1" } });

    expect([git.result.exitCode, inside.result.exitCode]).toEqual([2, 1]);
    expect(git.result.stdout).toContain("belongs to a repository");
    expect(inside.report.error._tag).toBe("InsideRun");
    expect(homeFiles(scope.home)).toEqual(before);
  });

  test("each row of the user install names the command that undoes it, and that command removes only its part", async () => {
    const scope = fixture();
    const report = await installed(scope);
    const undo = new Map(report.targets.map((row) => [row.id, row.undo]));

    expect(Object.fromEntries(undo)).toEqual({
      "hooks:claude": "ari uninstall --scope user --agent claude --hooks",
      "hooks:codex": "ari uninstall --scope user --agent codex --hooks",
      "skill:agents": "ari uninstall --scope user --agent codex --skills",
      "skill:claude": "ari uninstall --scope user --agent claude --skills",
    });
    const run = async (id: string): Promise<Report> => {
      const words = (undo.get(id) ?? "").split(" ").slice(1);
      const { report: done, result } = await userRunJson<Report>(repo, scope, [...words, "--yes"], TERMINAL);
      expect(result.exitCode).toBe(0);
      return done;
    };

    expect(summary((await run("hooks:codex")).targets)).toEqual([
      `hooks:codex ~/${CODEX_HOOKS} removed`,
      `manifest:- ~/${MANIFEST} restored`,
    ]);
    expect(summary((await run("skill:agents")).targets)).toContain(`user-skill:- ~/${AGENTS_SKILL} removed`);
    expect(existsSync(join(scope.home, CLAUDE_SKILL))).toBe(true);
    expect(userHooksInText("claude", readFileSync(join(scope.home, CLAUDE_SETTINGS), "utf8"))).toBe(true);

    const dryRun = await userInstallJson<InstallReport>(repo, scope, ["--dry-run"]);
    expect(dryRun.report.targets.every((row) => row.undo === null)).toBe(true);
  });
});
