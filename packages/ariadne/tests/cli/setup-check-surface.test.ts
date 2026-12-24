import { describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { writeHome, writeManifest, writeUserHooks, writeUserSkill } from "../helpers/setup-check";

type Suggestion = { command: string; reason: string };
type Check = { name: string; status: string; detail: string; hint: string | null };

const USER_SETUP = "user setup";
const MISSING_HOOKS = "ari's user hooks for Claude Code are missing";
const INSTALL_HOOKS = "ari install --scope user --agent claude --hooks";
const RAN = "user hooks ran";
const NEVER = "never in a repository with .ari/";
const RAN_HINT =
  "Start a session of each agent in a repository with .ari/; Codex runs a new or changed hook only after you review it in /hooks";
const HOUR_MILLISECONDS = 3_600_000;
const DAY_MILLISECONDS = 86_400_000;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }, { initialise: false }));

function outside(): string {
  const directory = join(repo.parent, "outside");
  mkdirSync(directory, { recursive: true });
  return directory;
}

async function suggested(cwd?: string): Promise<Suggestion[]> {
  const result = await ari(repo, ["--help", "--json"], { cwd });
  expect(result.exitCode).toBe(0);
  return (JSON.parse(result.stdout) as { suggestions: Suggestion[] }).suggestions;
}

async function ranChecks(cwd?: string): Promise<Check[]> {
  const result = await ari(repo, ["doctor", "--json"], { cwd });
  const report = JSON.parse(result.stdout) as { checks: Check[] };
  return report.checks.filter((check) => check.name === RAN);
}

async function userSetupChecks(cwd?: string): Promise<Check[]> {
  const result = await ari(repo, ["doctor", "--json"], { cwd });
  const report = JSON.parse(result.stdout) as { checks: Check[] };
  return report.checks.filter((check) => check.name === USER_SETUP);
}

describe("bare ari", () => {
  test("names the user install before the project rows, inside and outside a repository", async () => {
    expect(await suggested()).toEqual([{ command: "ari install", reason: "set up ari here: .ari/ is missing" }]);

    writeManifest(repo, { agents: ["claude"], skills: [] });
    expect(await suggested()).toEqual([
      { command: INSTALL_HOOKS, reason: MISSING_HOOKS },
      { command: "ari install", reason: "set up ari here: .ari/ is missing" },
    ]);
    expect(await suggested(outside())).toEqual([{ command: INSTALL_HOOKS, reason: MISSING_HOOKS }]);
  });

  test("names a missing skill place, and nothing once everything is in place", async () => {
    writeManifest(repo, { agents: ["claude", "codex"], skills: ["claude", "agents"] });
    writeUserHooks(repo, "claude");
    writeUserHooks(repo, "codex");
    writeUserSkill(repo, "claude");
    expect((await suggested(outside()))[0]).toEqual({
      command: "ari install --scope user --agent claude,codex",
      reason: "ari's user skill for Codex, Gemini CLI and Copilot CLI is missing",
    });
    writeUserSkill(repo, "agents");
    expect(await suggested(outside())).toEqual([]);
  });
});

describe("ari doctor", () => {
  test("reports the user setup inside and outside a repository, and only with a manifest", async () => {
    expect(await userSetupChecks()).toEqual([]);
    expect(await userSetupChecks(outside())).toEqual([]);

    writeManifest(repo, { agents: ["claude", "codex"], skills: ["claude"] });
    writeUserHooks(repo, "codex", "outdated");
    const expected: Check = {
      detail: `${MISSING_HOOKS}; ari's user hooks for Codex CLI are outdated; ari's user skill for Claude Code is missing`,
      hint: "Run 'ari install --scope user --agent claude,codex'",
      name: USER_SETUP,
      status: "warn",
    };
    expect(await userSetupChecks()).toEqual([expected]);
    expect(await userSetupChecks(outside())).toEqual([expected]);

    writeUserHooks(repo, "claude");
    writeUserHooks(repo, "codex");
    writeUserSkill(repo, "claude");
    expect(await userSetupChecks(outside())).toEqual([
      { detail: "everything ~/.ari/user-install.json lists is in place", hint: null, name: USER_SETUP, status: "ok" },
    ]);
  });

  test("names a file it could not check instead of calling the setup in place", async () => {
    writeManifest(repo, { agents: ["claude"], skills: [] });
    const settings = writeHome(repo, ".claude/settings.json", "{ not json");

    const [check] = await userSetupChecks(outside());
    expect(check?.status).toBe("warn");
    expect(check?.detail).toStartWith(`${settings} cannot be read: `);
    expect(check?.hint).toBe("Fix or remove the file, then run 'ari doctor' again");
  });

  test("reports when each listed agent's user hooks last ran, from ~/.ari/seen.json", async () => {
    expect(await ranChecks(outside())).toEqual([]);
    writeManifest(repo, { agents: ["claude", "codex"], skills: [] });
    const hoursAgo = new Date(Date.now() - HOUR_MILLISECONDS).toISOString();
    writeHome(repo, ".ari/seen.json", `${JSON.stringify({ claude: hoursAgo })}\n`);

    expect(await ranChecks(outside())).toEqual([
      { detail: `Claude Code today; Codex CLI ${NEVER}`, hint: RAN_HINT, name: RAN, status: "warn" },
    ]);

    const recent = new Date(Date.now() - 3 * DAY_MILLISECONDS - HOUR_MILLISECONDS).toISOString();
    writeHome(repo, ".ari/seen.json", `${JSON.stringify({ claude: hoursAgo, codex: recent })}\n`);
    expect(await ranChecks()).toEqual([
      { detail: "Claude Code today; Codex CLI 3 days ago", hint: null, name: RAN, status: "ok" },
    ]);

    const boundary = new Date(Date.now() - 14 * DAY_MILLISECONDS - HOUR_MILLISECONDS).toISOString();
    writeHome(repo, ".ari/seen.json", `${JSON.stringify({ claude: hoursAgo, codex: boundary })}\n`);
    expect(await ranChecks()).toEqual([
      { detail: "Claude Code today; Codex CLI 14 days ago", hint: RAN_HINT, name: RAN, status: "warn" },
    ]);

    const old = new Date(Date.now() - 20 * DAY_MILLISECONDS - HOUR_MILLISECONDS).toISOString();
    writeHome(repo, ".ari/seen.json", `${JSON.stringify({ claude: old, codex: recent })}\n`);
    expect(await ranChecks(outside())).toEqual([
      { detail: "Claude Code 20 days ago; Codex CLI 3 days ago", hint: RAN_HINT, name: RAN, status: "warn" },
    ]);
  });
});
