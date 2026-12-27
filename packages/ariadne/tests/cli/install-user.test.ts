import { describe, expect, test } from "bun:test";
import { lstatSync, mkdirSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { userHooksInText, userHooksText } from "../../src/services/hooks/user-hooks";
import { readUserManifest, USER_MANIFEST_SCHEMA } from "../../src/services/install/user-manifest";
import { USER_SKILL_TEXT } from "../../src/services/install/user-skill";
import { detectLegacy } from "../../src/services/legacy/detect";
import { SKILL_MARKER } from "../../src/services/legacy/skills";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { inTerminal } from "../helpers/terminal";
import {
  addAgent,
  changedFiles,
  homeFiles,
  userEnv,
  userInstall,
  userInstallJson,
  userScope,
  writeHomeFile,
} from "../helpers/user-scope";

type Row = {
  id: string;
  kind: string;
  agent: string | null;
  skill: string | null;
  file: string;
  link: string | null;
  action: string;
  reason: string | null;
};
type Report = {
  scope: string;
  ok: boolean;
  upToDate: boolean;
  agents: string[];
  targets: Row[];
  files: { file: string; text: string }[];
  warnings: { code: string; message: string; fix: string }[];
  checks: { name: string; ok: boolean; hint: string | null }[];
  next: string[];
};
type Failure = { error: { _tag: string; message: string } };
type Checked = Report & { manifest: { file: string; action: string } };

const PACKAGE_VERSION = (await Bun.file(join(import.meta.dir, "..", "..", "package.json")).json()).version as string;
const CLAUDE_SETTINGS = ".claude/settings.json";
const CODEX_HOOKS = ".codex/hooks.json";
const CLAUDE_SKILL = ".claude/skills/ari/SKILL.md";
const AGENTS_SKILL = ".agents/skills/ari/SKILL.md";
const HOOK_RECEIPTS = ".ari/receipts/user-hooks.json";
const SKILL_RECEIPTS = ".ari/receipts/user-skills.json";
const CREATED_DIRECTORIES = ".ari/receipts/user-directories.json";
const MANIFEST = ".ari/user-install.json";
const APPLY = ["--yes"];
const TERMINAL = { terminal: true };
const PROJECT_FLAGS: readonly (readonly string[])[] = [
  ["--git-hooks"],
  ["--pack", "tdd"],
  ["--run-setup", "bun install"],
  ["--signing"],
  ["--task-agent", "claude"],
  ["--task-model", "opus"],
  ["--review-agent", "codex"],
  ["--review-model", "gpt-5.5"],
];
const COMMENTED_SETTINGS = [
  "{",
  "    // my own settings",
  '    "model": "opus",',
  '    "permissions": {}',
  "}",
  "",
].join("\n");

const repo = perTestRepo(() => createRepo({ initialise: false }));

describe("ari install --scope user", () => {
  test("writes the session start hooks, both skills, their receipts and the manifest outside git, and nothing else", async () => {
    const scope = userScope(repo);
    const before = homeFiles(scope.home);

    const { report, result } = await userInstallJson<Report>(repo, scope, APPLY, TERMINAL);

    expect(result.exitCode).toBe(0);
    expect(report).toMatchObject({ agents: ["claude", "codex"], ok: true, scope: "user" });
    expect(report.targets.map((row) => [row.id, row.action])).toEqual([
      ["hooks:claude", "created"],
      ["hooks:codex", "created"],
      ["skill:claude", "created"],
      ["skill:agents", "created"],
    ]);
    const after = homeFiles(scope.home);
    expect(changedFiles(before, after)).toEqual(
      [
        AGENTS_SKILL,
        CLAUDE_SETTINGS,
        CLAUDE_SKILL,
        CODEX_HOOKS,
        CREATED_DIRECTORIES,
        MANIFEST,
        HOOK_RECEIPTS,
        SKILL_RECEIPTS,
      ].sort(),
    );
    expect(userHooksInText("claude", after[CLAUDE_SETTINGS] ?? null)).toBe(true);
    expect(userHooksInText("codex", after[CODEX_HOOKS] ?? null)).toBe(true);
    expect(after[CLAUDE_SETTINGS]).not.toContain("autoMemoryEnabled");
    expect(after[CLAUDE_SKILL]).toBe(USER_SKILL_TEXT);
    expect(after[AGENTS_SKILL]).toBe(USER_SKILL_TEXT);
    expect(readUserManifest({ HOME: scope.home })).toMatchObject({
      agents: ["claude", "codex"],
      ariVersion: PACKAGE_VERSION,
      schema: USER_MANIFEST_SCHEMA,
      skills: ["claude", "agents"],
    });
    expect(report.next.some((line) => line.includes("Codex") && line.includes("/hooks"))).toBe(true);
  });

  test("refuses to apply without a terminal or inside an unattended run, and previews and checks in both", async () => {
    const scope = userScope(repo);
    const before = homeFiles(scope.home);
    const run = { env: { ARI_RUN: "run-1" } };

    const plain = await userInstallJson<Failure>(repo, scope, APPLY);
    const inside = await userInstallJson<Failure>(repo, scope, APPLY, { ...TERMINAL, ...run });

    expect([plain.result.exitCode, inside.result.exitCode]).toEqual([1, 1]);
    expect(plain.report.error._tag).toBe("UserScopeNeedsTerminal");
    expect(inside.report.error._tag).toBe("InsideRun");
    expect(homeFiles(scope.home)).toEqual(before);

    const dryRun = await userInstallJson<Report>(repo, scope, ["--dry-run"], run);
    const check = await userInstallJson<Report>(repo, scope, ["--check"], run);

    expect([dryRun.result.exitCode, check.result.exitCode]).toEqual([0, 1]);
    expect(dryRun.report.files.length).toBe(4);
    expect(homeFiles(scope.home)).toEqual(before);
  });

  test("a dry run gives the exact text that the apply writes, through a linked settings file whose comments survive", async () => {
    const scope = userScope(repo);
    const target = writeHomeFile(scope, "dotfiles/claude.json", COMMENTED_SETTINGS);
    mkdirSync(join(scope.home, ".claude"));
    symlinkSync(target, join(scope.home, CLAUDE_SETTINGS));
    const before = homeFiles(scope.home);

    const preview = await userInstallJson<Report>(repo, scope, ["--dry-run"]);

    expect(preview.result.exitCode).toBe(0);
    expect(homeFiles(scope.home)).toEqual(before);
    const { report } = await userInstallJson<Report>(repo, scope, APPLY, TERMINAL);
    expect(report.ok).toBe(true);
    for (const file of preview.report.files) expect(readFileSync(file.file, "utf8"), file.file).toBe(file.text);
    expect(preview.report.files.map((file) => file.file).sort()).toEqual(
      report.targets
        .filter((row) => row.action === "created" || row.action === "updated")
        .map((row) => row.file)
        .sort(),
    );
    const claude = report.targets.find((row) => row.id === "hooks:claude");
    expect(claude).toMatchObject({ action: "updated", link: realpathSync(target) });
    expect(lstatSync(join(scope.home, CLAUDE_SETTINGS)).isSymbolicLink()).toBe(true);
    const written = readFileSync(target, "utf8");
    expect(written).toContain("    // my own settings");
    expect(written).toContain('    "model": "opus",');
    expect(userHooksInText("claude", written)).toBe(true);

    const settled = homeFiles(scope.home);
    const again = await userInstallJson<Report>(repo, scope, APPLY, TERMINAL);

    expect(again.report.targets.map((row) => row.action)).toEqual(["unchanged", "unchanged", "unchanged", "unchanged"]);
    expect(again.report.upToDate).toBe(true);
    expect(homeFiles(scope.home)).toEqual(settled);
  });

  test("chooses the agents on PATH and those already installed, and leaves Cursor out beside Claude Code", async () => {
    const scope = userScope(repo);
    addAgent(scope, "cursor-agent");
    writeHomeFile(scope, ".gemini/settings.json", userHooksText("gemini", null));
    const cursorText = userHooksText("cursor", null);
    writeHomeFile(scope, ".cursor/hooks.json", cursorText);

    const { report } = await userInstallJson<Report>(repo, scope, APPLY, TERMINAL);

    expect(report.agents).toEqual(["claude", "codex", "gemini"]);
    expect(report.targets.some((row) => row.agent === "cursor")).toBe(false);
    expect(report.warnings.map((warning) => warning.code)).toEqual(["hooks-twice"]);
    expect(readFileSync(join(scope.home, ".cursor/hooks.json"), "utf8")).toBe(cursorText);

    const both = await userInstallJson<Report>(repo, scope, ["--agent", "claude,cursor", "--dry-run"]);

    expect(both.report.targets.map((row) => row.id)).toEqual(["hooks:claude", "hooks:cursor", "skill:claude"]);
    expect(both.report.warnings.map((warning) => warning.code)).toEqual(["hooks-twice"]);
  });

  test("--hooks writes no skill", async () => {
    const scope = userScope(repo);

    const { report } = await userInstallJson<Report>(repo, scope, ["--hooks", "--yes"], TERMINAL);

    expect(report.targets.map((row) => row.id)).toEqual(["hooks:claude", "hooks:codex"]);
    const files = Object.keys(homeFiles(scope.home));
    expect(files.filter((file) => file.endsWith("SKILL.md"))).toEqual([]);
  });

  test("writes a skill once when both skill places are one directory, and never touches a skill it did not write", async () => {
    const scope = userScope(repo);
    mkdirSync(join(scope.home, ".claude/skills"), { recursive: true });
    mkdirSync(join(scope.home, ".agents"));
    symlinkSync(join(scope.home, ".claude/skills"), join(scope.home, ".agents/skills"));

    const { report } = await userInstallJson<Report>(repo, scope, APPLY, TERMINAL);

    const claude = report.targets.find((row) => row.id === "skill:claude");
    const agents = report.targets.find((row) => row.id === "skill:agents");
    expect(claude?.action).toBe("created");
    expect(agents?.action).toBe("skipped");
    expect(agents?.reason).toContain(claude?.file ?? "<none>");
    expect(readFileSync(join(scope.home, CLAUDE_SKILL), "utf8")).toBe(USER_SKILL_TEXT);
    expect(lstatSync(join(scope.home, ".agents/skills")).isSymbolicLink()).toBe(true);
  });

  test("skips a SKILL.md at the skill's place that ari did not write and leaves it byte for byte", async () => {
    const scope = userScope(repo);
    const mine = "---\nname: ari\ndescription: my own\n---\nMine.\n";
    writeHomeFile(scope, CLAUDE_SKILL, mine);

    const { report } = await userInstallJson<Report>(repo, scope, APPLY, TERMINAL);

    const claude = report.targets.find((row) => row.id === "skill:claude");
    expect(claude).toMatchObject({ action: "skipped", file: join(scope.home, CLAUDE_SKILL) });
    expect(claude?.reason).toContain("not written by ari");
    expect(readFileSync(join(scope.home, CLAUDE_SKILL), "utf8")).toBe(mine);
    expect(report.targets.find((row) => row.id === "skill:agents")?.action).toBe("created");
  });

  test("a target that fails in the preview stops the apply, and the report claims no write", async () => {
    const scope = userScope(repo);
    writeHomeFile(scope, CODEX_HOOKS, "{ not json");
    const before = homeFiles(scope.home);

    const { report, result } = await userInstallJson<Report>(repo, scope, APPLY, TERMINAL);

    expect(result.exitCode).toBe(1);
    expect(report.ok).toBe(false);
    expect(report.targets.map((row) => [row.id, row.action])).toEqual([
      ["hooks:claude", "pending"],
      ["hooks:codex", "failed"],
      ["skill:claude", "pending"],
      ["skill:agents", "pending"],
    ]);
    expect(homeFiles(scope.home)).toEqual(before);
  });

  test("the guided install shows the plan and writes only after the person confirms it", async () => {
    const scope = userScope(repo);
    const before = homeFiles(scope.home);
    const argv = ["install", "--scope", "user"];

    const declined = await inTerminal(repo, argv, { "Write these changes?": false }, userEnv(repo, scope));

    expect(declined.shown.map((prompt) => prompt.message)).toEqual(["Write these changes?"]);
    expect(homeFiles(scope.home)).toEqual(before);

    const accepted = await inTerminal(repo, argv, { "Write these changes?": true }, userEnv(repo, scope));

    expect(accepted.exitCode).toBe(0);
    expect(readFileSync(join(scope.home, CLAUDE_SKILL), "utf8")).toBe(USER_SKILL_TEXT);
  });

  test("a SKILL.md that ari did not write, behind both linked skill places, gives both rows the same reason", async () => {
    const scope = userScope(repo);
    const mine = "# mine\n";
    writeHomeFile(scope, CLAUDE_SKILL, mine);
    mkdirSync(join(scope.home, ".agents"));
    symlinkSync(join(scope.home, ".claude/skills"), join(scope.home, ".agents/skills"));

    const { report } = await userInstallJson<Report>(repo, scope, APPLY, TERMINAL);

    const skills = report.targets.filter((row) => row.kind === "skill");
    expect(skills.map((row) => row.action)).toEqual(["skipped", "skipped"]);
    for (const row of skills) expect(row.reason).toContain("not written by ari");
    expect(readFileSync(join(scope.home, CLAUDE_SKILL), "utf8")).toBe(mine);
  });

  test("--check counts a manifest that would change, such as one from an older ari", async () => {
    const scope = userScope(repo);
    expect((await userInstall(repo, scope, APPLY, TERMINAL)).exitCode).toBe(0);
    const manifest = join(scope.home, MANIFEST);
    const stale = JSON.parse(readFileSync(manifest, "utf8")) as Record<string, unknown>;
    writeHomeFile(scope, MANIFEST, `${JSON.stringify({ ...stale, ariVersion: "0.0.1" })}\n`);

    const { report, result } = await userInstallJson<Checked>(repo, scope, ["--check"]);

    expect(result.exitCode).toBe(1);
    expect(report).toMatchObject({ manifest: { action: "pending" }, upToDate: false });
    expect(report.checks[0]?.name).toBe("user install plan");
    expect(JSON.stringify(report.checks[0])).toContain("user-install.json");
  });

  test("warns when the home directory is a git repository that ari governs, and only then", async () => {
    const scope = userScope(repo);
    mkdirSync(join(scope.home, ".git"));

    const plain = await userInstallJson<Report>(repo, scope, ["--dry-run"]);
    expect(plain.report.warnings).toEqual([]);

    writeHomeFile(scope, ".ari/config.json", "{}\n");
    const { report } = await userInstallJson<Report>(repo, scope, ["--dry-run"]);

    expect(report.warnings.map((warning) => warning.code)).toEqual(["home-repository"]);
  });

  test.each(PROJECT_FLAGS.map((flags) => [flags[0] ?? "", flags]))(
    "%s cannot go with --scope user",
    async (_flag, flags) => {
      const scope = userScope(repo);
      const before = homeFiles(scope.home);

      const { report, result } = await userInstallJson<Failure>(repo, scope, [...flags, "--yes"], TERMINAL);

      expect(result.exitCode).toBe(2);
      expect(report.error._tag).toBe("InstallScopeConflict");
      expect(homeFiles(scope.home)).toEqual(before);
    },
  );

  test("an unknown scope is a usage error", async () => {
    const scope = userScope(repo);

    const result = await userInstall(repo, scope, ["--scope", "everywhere", "--dry-run"]);

    expect(result.exitCode).toBe(2);
  });

  test("--check fails with the command that brings the user install up to date, and passes once it is", async () => {
    const scope = userScope(repo);

    const stale = await userInstallJson<Report>(repo, scope, ["--check"]);

    expect(stale.result.exitCode).toBe(1);
    expect(stale.report.checks[0]).toMatchObject({
      hint: "ari install --scope user --agent claude,codex --yes",
      name: "user install plan",
      ok: false,
    });
    expect((await userInstall(repo, scope, APPLY, TERMINAL)).exitCode).toBe(0);
    const current = await userInstallJson<Report>(repo, scope, ["--check"]);
    expect(current.result.exitCode).toBe(0);
    expect(current.report.upToDate).toBe(true);
  });

  test("the skill names itself ari, teaches the task loop and the people-only commands, and is no 0.7 skill", async () => {
    const [, front = "", body = ""] = USER_SKILL_TEXT.split("---\n");
    const matter = Bun.YAML.parse(front) as { name: string; description: string };

    expect(matter.name).toBe("ari");
    expect(matter.description.length).toBeGreaterThan(0);
    expect(matter.description.length).toBeLessThan(1536);
    for (const taught of ["`ari next`", "`ari check`", "`ari done`", "`ari note ", "`ari context`", " --block "]) {
      expect(body).toContain(taught);
    }
    expect(body).toContain("with `ari propose`, tell the person the one command that it prints, and stop");
    expect(body).toContain(
      "Only people decide: never run `ari memory --restore`, `ari install --signing` or `ari install --presence`, and start `ari approve` only when the session start says that you may.",
    );
    expect(USER_SKILL_TEXT).not.toContain(SKILL_MARKER);
    expect(USER_SKILL_TEXT.toLowerCase()).not.toContain("ariadne");

    const scope = userScope(repo);
    expect((await userInstall(repo, scope, APPLY, TERMINAL)).exitCode).toBe(0);
    expect(detectLegacy(scope.home, "user").skills).toEqual([]);
  });
});
