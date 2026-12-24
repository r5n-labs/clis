import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { HOOK_ADAPTERS } from "../../src/services/hooks/adapters";
import { agentHooksText } from "../../src/services/hooks/install";
import { type AriResult, ari, cliEnv, startedTask } from "../helpers/cli";
import { createRepo, perTestRepo, seededRepo, type TestRepo } from "../helpers/git-repo";
import { gitShim } from "../helpers/run-queue";
import type { ContractFields } from "../helpers/tasks";

type Agent = "claude" | "codex" | "gemini" | "cursor" | "copilot";

const AGENTS: readonly Agent[] = ["claude", "codex", "gemini", "cursor", "copilot"];
const ALLOW_OF: Readonly<Record<Agent, string>> = { claude: "", codex: "", copilot: "", cursor: "{}", gemini: "" };
const CONTEXT_OF: Readonly<Record<Agent, (stdout: string) => string>> = {
  claude: (stdout) => stdout,
  codex: (stdout) => stdout,
  copilot: (stdout) => JSON.parse(stdout).additionalContext,
  cursor: (stdout) => JSON.parse(stdout).additional_context,
  gemini: (stdout) => JSON.parse(stdout).hookSpecificOutput.additionalContext,
};
const RULES_LINE = "Rules:";
const ASIDE = "steps aside";
const CONTEXT = "gives the context";
const NO_TRANSPILER_CACHE = { BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" };
const HOUR_MILLISECONDS = 3_600_000;
const HALF_HOUR_MILLISECONDS = 1_800_000;
const TASK: ContractFields = {
  checks: { app: { run: "test -f src/app.txt" } },
  criteria: [{ checks: ["app"], id: "AC-1", text: "The app exists" }],
  scope: ["src/**"],
  title: "Keep the app",
};

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

function home(target: TestRepo = repo): string {
  return join(target.parent, "home");
}

function root(target: TestRepo = repo): string {
  return realpathSync(target.root);
}

function geminiEnv(target: TestRepo = repo): Record<string, string> {
  return {
    GEMINI_CLI_TRUST_WORKSPACE: "",
    GEMINI_CLI_TRUSTED_FOLDERS_PATH: join(home(target), ".gemini", "trustedFolders.json"),
    GEMINI_RESTRICTED_MODE: "",
  };
}

async function userStart(
  agent: Agent,
  options: { env?: Record<string, string>; payload?: object; target?: TestRepo; cwd?: string } = {},
): Promise<AriResult> {
  const target = options.target ?? repo;
  const payload = options.payload ?? { cwd: target.root, source: "startup" };
  return ari(target, ["hook", agent, "session-start"], {
    cwd: options.cwd,
    env: { ...geminiEnv(target), ARI_HOOK_SCOPE: "user", ...options.env },
    stdin: JSON.stringify(payload),
  });
}

function register(agent: Agent, target: TestRepo = repo): void {
  const adapter = HOOK_ADAPTERS.find((candidate) => candidate.name === agent);
  if (adapter === undefined) throw new Error(`no adapter for ${agent}`);
  target.write(adapter.file, agentHooksText(adapter, null));
}

function writeHome(file: string, text: string, target: TestRepo = repo): void {
  const path = join(home(target), file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function trustHost(agent: Agent): void {
  if (agent === "codex") writeHome(".codex/config.toml", `[projects."${root()}"]\ntrust_level = "trusted"\n`);
  if (agent === "gemini") writeHome(".gemini/trustedFolders.json", JSON.stringify({ [root()]: "TRUST_FOLDER" }));
}

function journalLines(task: string): number {
  const path = join(repo.root, ".git", "ari", "journal", `${task}.jsonl`);
  return existsSync(path)
    ? readFileSync(path, "utf8")
        .split("\n")
        .filter((line) => line.length > 0).length
    : 0;
}

function answerOf(result: AriResult, agent: Agent): string {
  if (result.exitCode !== 0) return `exit ${result.exitCode}: ${result.stderr}`;
  const stdout = result.stdout.trim();
  if (stdout === ALLOW_OF[agent]) return ASIDE;
  return CONTEXT_OF[agent](stdout).includes(RULES_LINE) ? CONTEXT : stdout;
}

function seenPath(target: TestRepo = repo): string {
  return join(home(target), ".ari", "seen.json");
}

function listing(directory: string): string[] {
  return readdirSync(directory, { recursive: true })
    .map(String)
    .filter((path) => !path.startsWith("git-shim"))
    .sort();
}

describe("a user copy where the repository registers ari", () => {
  test.each(AGENTS)("steps aside for %s's project hooks and journals nothing", async (agent) => {
    const task = await startedTask(repo, TASK);
    expect(answerOf(await userStart(agent), agent)).toBe(CONTEXT);
    register(agent);
    trustHost(agent);
    const before = journalLines(task);
    expect(answerOf(await userStart(agent), agent)).toBe(ASIDE);
    expect(journalLines(task)).toBe(before);
  });

  test.each(["cursor", "copilot"] as const)(
    "steps aside for %s where only Claude Code's hooks are registered",
    async (agent) => {
      register("claude");
      expect(answerOf(await userStart(agent), agent)).toBe(ASIDE);
    },
  );

  test("answers as Cursor when a Claude copy receives Cursor's payload", async () => {
    const cursorHome = join(home(), ".cursor");
    mkdirSync(cursorHome, { recursive: true });
    for (const payload of [{ workspace_roots: [repo.root] }, { cursor_version: "2.0", workspace_roots: [repo.root] }]) {
      expect(answerOf(await userStart("claude", { cwd: cursorHome, payload }), "cursor")).toBe(CONTEXT);
    }
    register("claude");
    expect(
      answerOf(await userStart("claude", { cwd: cursorHome, payload: { workspace_roots: [repo.root] } }), "cursor"),
    ).toBe(ASIDE);
  });

  test("runs where the repository registers another agent only", async () => {
    register("codex");
    expect(answerOf(await userStart("claude"), "claude")).toBe(CONTEXT);
  });
});

describe("a user copy for a host that may skip project hooks", () => {
  test("gives the context where Codex does not trust the project and steps aside where it does", async () => {
    register("codex");
    expect(answerOf(await userStart("codex"), "codex")).toBe(CONTEXT);
    writeHome(".codex/config.toml", `model = "x"\n[projects."${root()}"]\ntrust_level = "untrusted"\n`);
    expect(answerOf(await userStart("codex"), "codex")).toBe(CONTEXT);
    writeHome(".codex/config.toml", `[projects."${join(root(), "elsewhere")}"]\ntrust_level = "trusted"\n`);
    expect(answerOf(await userStart("codex"), "codex")).toBe(CONTEXT);
    writeHome(".codex/config.toml", `[projects."${root()}"]\ntrust_level = "trusted"\n`);
    expect(answerOf(await userStart("codex"), "codex")).toBe(ASIDE);
    writeHome(".codex/config.toml", "[[[ not toml\n");
    expect(answerOf(await userStart("codex"), "codex")).toBe(ASIDE);
  });

  test("reads Codex trust for the working directory as given and as resolved", async () => {
    register("codex");
    const given = join(repo.root, "src");
    const start = { payload: { cwd: given, source: "startup" } };
    writeHome(".codex/config.toml", `[projects."${given}"]\ntrust_level = "trusted"\n`);
    expect(answerOf(await userStart("codex", start), "codex")).toBe(ASIDE);
    writeHome(".codex/config.toml", `[projects."${join(root(), "src")}"]\ntrust_level = "trusted"\n`);
    expect(answerOf(await userStart("codex", start), "codex")).toBe(ASIDE);
    writeHome(".codex/config.toml", `[projects."${given}"]\ntrust_level = "untrusted"\n`);
    expect(answerOf(await userStart("codex", start), "codex")).toBe(CONTEXT);
  });

  test("follows Gemini's trust variables", async () => {
    register("gemini");
    writeHome(".gemini/trustedFolders.json", JSON.stringify({ [root()]: "TRUST_FOLDER" }));
    expect(answerOf(await userStart("gemini", { env: { GEMINI_CLI_TRUST_WORKSPACE: "false" } }), "gemini")).toBe(
      CONTEXT,
    );
    expect(answerOf(await userStart("gemini", { env: { GEMINI_RESTRICTED_MODE: "true" } }), "gemini")).toBe(CONTEXT);
    writeHome(".gemini/trustedFolders.json", JSON.stringify({ [root()]: "DO_NOT_TRUST" }));
    expect(answerOf(await userStart("gemini", { env: { GEMINI_CLI_TRUST_WORKSPACE: "true" } }), "gemini")).toBe(ASIDE);
  });

  test("follows Gemini's folder trust switch and rules", async () => {
    register("gemini");
    const deep = join(root(), "src");
    const deepStart = { payload: { cwd: deep, source: "startup" } };
    writeHome(".gemini/trustedFolders.json", JSON.stringify({ [root()]: "DO_NOT_TRUST" }));
    expect(answerOf(await userStart("gemini"), "gemini")).toBe(CONTEXT);
    writeHome(".gemini/settings.json", '{\n  // mine\n  "security": { "folderTrust": { "enabled": false } }\n}\n');
    expect(answerOf(await userStart("gemini"), "gemini")).toBe(ASIDE);
    writeHome(".gemini/settings.json", "{}\n");
    writeHome(".gemini/trustedFolders.json", JSON.stringify({ [deep]: "TRUST_PARENT" }));
    expect(answerOf(await userStart("gemini"), "gemini")).toBe(ASIDE);
    writeHome(".gemini/trustedFolders.json", JSON.stringify({ [deep]: "TRUST_FOLDER", [root()]: "DO_NOT_TRUST" }));
    expect(answerOf(await userStart("gemini", deepStart), "gemini")).toBe(ASIDE);
    expect(answerOf(await userStart("gemini"), "gemini")).toBe(CONTEXT);
  });

  test("steps aside where it cannot tell whether Gemini loads project hooks", async () => {
    register("gemini");
    expect(answerOf(await userStart("gemini"), "gemini")).toBe(ASIDE);
    writeHome(".gemini/trustedFolders.json", JSON.stringify({ [join(root(), "elsewhere")]: "DO_NOT_TRUST" }));
    expect(answerOf(await userStart("gemini"), "gemini")).toBe(ASIDE);
    writeHome(".gemini/settings.json", "{ not json");
    writeHome(".gemini/trustedFolders.json", JSON.stringify({ [root()]: "DO_NOT_TRUST" }));
    expect(answerOf(await userStart("gemini"), "gemini")).toBe(ASIDE);
  });
});

describe("a user copy in a repository without .ari", () => {
  test.each(AGENTS)("for %s allows, writes nothing and starts no git process", async (agent) => {
    const bare = await createRepo({ initialise: false });
    try {
      const shim = gitShim(bare);
      const env = { ...NO_TRANSPILER_CACHE, PATH: `${shim.directory}:${cliEnv(bare).PATH}` };
      const before = listing(bare.parent);
      const result = await userStart(agent, { env, target: bare });
      expect(answerOf(result, agent)).toBe(ASIDE);
      expect(shim.calls()).toEqual([]);
      expect(listing(bare.parent)).toEqual(before);
    } finally {
      bare.dispose();
    }
  });
});

describe("the liveness marker", () => {
  test("records the host in a governed repository, also when the copy steps aside", async () => {
    expect(answerOf(await userStart("codex"), "codex")).toBe(CONTEXT);
    const first = JSON.parse(readFileSync(seenPath(), "utf8"));
    expect(Object.keys(first)).toEqual(["codex"]);
    expect(Number.isNaN(Date.parse(first.codex))).toBe(false);
    register("claude");
    expect(answerOf(await userStart("claude"), "claude")).toBe(ASIDE);
    expect(Object.keys(JSON.parse(readFileSync(seenPath(), "utf8"))).sort()).toEqual(["claude", "codex"]);
  });

  test("keeps a time younger than an hour and replaces an older one", async () => {
    const recent = new Date(Date.now() - HALF_HOUR_MILLISECONDS).toISOString();
    writeHome(".ari/seen.json", `${JSON.stringify({ claude: recent })}\n`);
    const kept = readFileSync(seenPath(), "utf8");
    await userStart("claude");
    expect(readFileSync(seenPath(), "utf8")).toBe(kept);
    const old = new Date(Date.now() - 2 * HOUR_MILLISECONDS).toISOString();
    writeHome(".ari/seen.json", `${JSON.stringify({ claude: old, gemini: old })}\n`);
    await userStart("claude");
    const seen = JSON.parse(readFileSync(seenPath(), "utf8"));
    expect(Date.parse(seen.claude)).toBeGreaterThan(Date.parse(old) + HOUR_MILLISECONDS);
    expect(seen.gemini).toBe(old);
  });

  test("replaces an unreadable marker", async () => {
    writeHome(".ari/seen.json", "not json\n");
    await userStart("claude");
    expect(Object.keys(JSON.parse(readFileSync(seenPath(), "utf8")))).toEqual(["claude"]);
  });

  test("never changes the answer when it cannot be written", async () => {
    writeHome(".ari", "a file where the directory belongs\n");
    const result = await userStart("claude");
    expect(answerOf(result, "claude")).toBe(CONTEXT);
    expect(readFileSync(join(home(), ".ari"), "utf8")).toBe("a file where the directory belongs\n");
  });

  test("is never written by a project hook", async () => {
    const result = await ari(repo, ["hook", "claude", "session-start"], {
      stdin: JSON.stringify({ cwd: repo.root, source: "startup" }),
    });
    expect(answerOf(result, "claude")).toBe(CONTEXT);
    expect(existsSync(seenPath())).toBe(false);
  });
});
