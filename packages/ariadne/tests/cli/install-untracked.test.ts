import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { installationPath, installer, prepareInstallation } from "../helpers/installation";
import { type Answer, INITIAL, inTerminal, type TerminalSession } from "../helpers/terminal";

type Warning = { code: string; message: string; fix: string };
type Row = { agent: string | null; kind: string; file: string | null; action: string };
type Report = { ok: boolean; targets: Row[]; warnings: Warning[] };
type Doctor = { checks: { name: string; status: string }[] };

const CODE = "hooks-untracked";
const SEALED = 0o000;
const SEARCHABLE = 0o755;
const PLAN_TITLE = "Plan";
const GUIDED: Record<string, Answer> = {
  "Default methodology pack for new tasks": "basic",
  "Run tasks and reviews on different agents or models?": false,
  "What should ari install?": INITIAL,
  "Which agents do you use in this repository?": INITIAL,
  "Write these changes?": true,
};
const GUTTER = /^[\s│┃|◇◆▲●■□└┌├─]+/u;
const SPACES = /\s+/g;

const repo = perTestRepo(() => createRepo({ initialise: false }));
const { installJson } = installer<Report>(() => repo);

beforeEach(async () => {
  await prepareInstallation(repo);
});

function untracked(file: string, directory: string): Warning {
  return {
    code: CODE,
    fix: `Commit ${file}, or add ${directory}/ to .gitignore`,
    message: `${file} is untracked and not ignored by git, so formatters and linters that walk the repository will read it`,
  };
}

function hookWarnings(report: Report): Warning[] {
  return report.warnings.filter((warning) => warning.code === CODE);
}

async function hooksOf(args: readonly string[]): Promise<Warning[]> {
  const { report, result } = await installJson(args);
  expect(result.exitCode, result.stderr).toBe(0);
  return hookWarnings(report);
}

function session(script: Record<string, Answer>, flags: readonly string[] = []): Promise<TerminalSession> {
  return inTerminal(repo, ["install", ...flags], script, { PATH: installationPath(repo) });
}

function shown(stdout: string): string {
  return Bun.stripANSI(stdout)
    .split("\n")
    .map((line) => line.replace(GUTTER, ""))
    .join(" ")
    .replace(SPACES, " ");
}

function times(text: string, part: string): number {
  return text.split(part).length - 1;
}

function beforePlan(text: string, part: string): boolean {
  const at = text.indexOf(part);
  return at >= 0 && at < text.indexOf(` ${PLAN_TITLE} `, at);
}

describe("ari install warns about a hooks file that git neither tracks nor ignores", () => {
  test("names each hooks file it writes, and stops once the file is committed or ignored", async () => {
    expect(await hooksOf(["--agent", "claude", "--hooks"])).toEqual([untracked(".claude/settings.json", ".claude")]);

    await repo.commitAll("claude hooks");
    expect(await hooksOf(["--agent", "claude", "--hooks"])).toEqual([]);
    expect(await hooksOf(["--agent", "gemini", "--hooks"])).toEqual([untracked(".gemini/settings.json", ".gemini")]);

    repo.write(".gitignore", ".gemini/\n");
    expect(await hooksOf(["--agent", "gemini", "--hooks"])).toEqual([]);
  });

  test("names a hooks file that the install keeps unchanged, but none that it does not plan or of an agent it does not cover", async () => {
    expect(await hooksOf(["--agent", "codex", "--hooks"])).toEqual([untracked(".codex/hooks.json", ".codex")]);

    expect(await hooksOf(["--agent", "codex", "--hooks"])).toEqual([untracked(".codex/hooks.json", ".codex")]);
    expect(await hooksOf(["--agent", "codex", "--yes"])).toEqual([untracked(".codex/hooks.json", ".codex")]);
    expect(await hooksOf(["--agent", "codex", "--git-hooks"])).toEqual([]);
    expect(await hooksOf(["--agent", "claude", "--hooks"])).toEqual([untracked(".claude/settings.json", ".claude")]);
  });

  test("names a hooks file of a nested directory with its own directory", async () => {
    expect(await hooksOf(["--agent", "copilot", "--hooks"])).toEqual([
      untracked(".github/hooks/ari.json", ".github/hooks"),
    ]);
  });

  test("leaves out a hooks file beyond a symbolic link, which git cannot track there, and still installs", async () => {
    const elsewhere = join(repo.parent, "gemini-settings");
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, join(repo.root, ".gemini"));

    const { report, result } = await installJson(["--agent", "gemini", "--hooks"]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(report.targets.map((row) => `${row.kind}:${row.file} ${row.action}`)).toContain(
      "hooks:.gemini/settings.json created",
    );
    expect(hookWarnings(report)).toEqual([]);
  });

  test("leaves out a hooks file inside a submodule, whose own repository tracks it, and doctor still reads the state", async () => {
    const settings = join(repo.parent, "agent-settings");
    mkdirSync(settings);
    await repo.gitIn(settings, "init", "--quiet", "--initial-branch", "main");
    writeFileSync(join(settings, "README.md"), "Shared agent settings.\n");
    await repo.gitIn(settings, "add", "README.md");
    await repo.gitIn(settings, "-c", "user.name=T", "-c", "user.email=t@example.test", "commit", "-qm", "base");
    for (const path of [".claude", ".github/hooks"]) {
      await repo.git("-c", "protocol.file.allow=always", "submodule", "add", "--quiet", settings, path);
    }
    await repo.commitAll("agent settings as submodules");

    const { report, result } = await installJson(["--agent", "claude,copilot,codex", "--hooks", "--dry-run"]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(hookWarnings(report)).toEqual([untracked(".codex/hooks.json", ".codex")]);
    const doctor = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as Doctor;
    expect(doctor.checks.filter((check) => check.status === "fail").map((check) => check.name)).not.toContain(
      "integrations",
    );
  });

  test.skipIf(process.getuid?.() === 0)(
    "leaves out a hooks file under a directory that cannot be searched, and the other agents still install",
    async () => {
      const sealed = join(repo.root, ".github");
      mkdirSync(join(sealed, "hooks"), { recursive: true });
      chmodSync(sealed, SEALED);
      try {
        const codex = await installJson(["--agent", "codex", "--hooks", "--dry-run"]);
        const both = await installJson(["--agent", "copilot,codex", "--hooks", "--dry-run"]);
        const doctor = JSON.parse((await ari(repo, ["doctor", "--json"])).stdout) as Doctor;

        expect(codex.result.exitCode, codex.result.stderr).toBe(0);
        expect(hookWarnings(codex.report)).toEqual([untracked(".codex/hooks.json", ".codex")]);
        expect(both.result.exitCode, both.result.stderr).toBe(0);
        expect(both.report.targets.map((row) => `${row.kind}:${row.agent} ${row.file}`)).toContain(
          "hooks:copilot .github/hooks/ari.json",
        );
        expect(hookWarnings(both.report)).toEqual([untracked(".codex/hooks.json", ".codex")]);
        expect(doctor.checks.find((check) => check.name === "integrations")?.status).not.toBe("fail");
      } finally {
        chmodSync(sealed, SEARCHABLE);
      }
    },
  );
});

describe("the guided install shows the warnings that depend on the chosen targets", () => {
  test("shows hooks-untracked once for each chosen hooks file, after the questions and before the plan", async () => {
    const result = await session(GUIDED);
    const text = shown(result.stdout);

    expect(result.exitCode, result.stderr).toBe(0);
    for (const warning of [untracked(".claude/settings.json", ".claude"), untracked(".codex/hooks.json", ".codex")]) {
      expect(times(text, warning.message)).toBe(1);
      expect(beforePlan(text, warning.message)).toBe(true);
    }
  });

  test("shows no hooks-untracked when no hooks target is chosen", async () => {
    const result = await session({ ...GUIDED, "What should ari install?": ["git"] });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(shown(result.stdout)).not.toContain("is untracked and not ignored by git");
  });

  test("shows run-setup-untrusted once when --run-setup changes run.setup, and not when it keeps it", async () => {
    const flags = ["--agent", "claude", "--hooks", "--run-setup", "bun install"];
    const message = 'run.setup will start ["bun","install"] in every new run worktree';

    const first = await session(GUIDED, flags);
    const text = shown(first.stdout);

    expect(first.exitCode, first.stderr).toBe(0);
    expect(times(text, message)).toBe(1);
    expect(beforePlan(text, message)).toBe(true);
    expect(times(text, untracked(".claude/settings.json", ".claude").message)).toBe(1);

    const again = await session(GUIDED, flags);
    expect(again.exitCode, again.stderr).toBe(0);
    expect(shown(again.stdout)).not.toContain(message);
  });
});
