import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";

type Change = { name: string; action: string; preset?: string; entry?: Record<string, unknown> };
type Listing = {
  agents: {
    name: string;
    roles: string[];
    env: string[];
    inheritEnv: boolean;
    model: string | null;
    modelFlag: string | null;
    command: string[];
    reviewCommand: string[] | null;
    timeoutSeconds: number | null;
  }[];
  routing: { default: unknown; stages: Record<string, unknown>; review: unknown };
};
type Detected = { preset: string; binary: string; path: string | null; version: string | null };

const EXECUTABLE_MODE = 0o755;
const BYPASS_FLAGS = [
  "--dangerously-skip-permissions",
  "bypassPermissions",
  "--yolo",
  "yolo",
  "--dangerously-bypass-approvals-and-sandbox",
  "danger-full-access",
  "--full-auto",
  "--allow-dangerously-skip-permissions",
];
const PRESETS = {
  claude: {
    command: ["claude", "-p", "{prompt}", "--permission-mode", "acceptEdits"],
    review: ["claude", "-p", "{prompt}", "--tools", "Read,Grep,Glob", "--permission-mode", "dontAsk"],
  },
  codex: {
    command: ["codex", "exec", "--sandbox", "workspace-write", "{prompt}"],
    review: ["codex", "exec", "--sandbox", "read-only", "{prompt}"],
  },
  gemini: {
    command: ["gemini", "--approval-mode", "auto_edit", "-p", "{prompt}"],
    review: ["gemini", "--approval-mode", "plan", "-p", "{prompt}"],
  },
};

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
  await expectOk(repo, ["init"]);
});

afterEach(() => {
  repo.dispose();
});

function config(): Record<string, unknown> & { agents: Record<string, Record<string, unknown>> } {
  return JSON.parse(repo.read(".ari/config.json"));
}

function writeConfig(value: object, indent: string | number = 2): void {
  repo.write(".ari/config.json", `${JSON.stringify(value, null, indent)}\n`);
}

describe("ari agents add", () => {
  test.each(Object.entries(PRESETS))(
    "%s: least-privilege, non-interactive flags for every role",
    async (name, preset) => {
      const task = await ariJson<Change>(repo, ["agents", "add", name]);
      expect(task).toEqual({
        action: "updated",
        entry: { command: preset.command, modelFlag: "--model", roles: ["task"] },
        name,
        preset: name,
      });
      const review = await ariJson<Change>(repo, [
        "agents",
        "add",
        name,
        "--name",
        `${name}-review`,
        "--role",
        "review",
      ]);
      expect(review.entry).toEqual({ command: preset.review, modelFlag: "--model", roles: ["review"] });
      const both = await ariJson<Change>(repo, ["agents", "add", name, "--name", `${name}-both`, "--role", "both"]);
      expect(both.entry).toEqual({
        command: preset.command,
        modelFlag: "--model",
        reviewCommand: preset.review,
        roles: ["task", "review"],
      });

      for (const entry of Object.values(config().agents)) {
        const words = [...(entry.command as string[]), ...((entry.reviewCommand as string[] | undefined) ?? [])];
        expect(words.filter((word) => BYPASS_FLAGS.some((flag) => word.includes(flag)))).toEqual([]);
      }
    },
  );

  test("keeps $schema, the other keys and the file's formatting, and a second add changes no byte", async () => {
    const { agents: _, ...rest } = config();
    writeConfig({ $schema: "./node_modules/@r5n/ariadne/schema.json", ...rest, agents: {} }, 4);
    const before = repo.read(".ari/config.json");

    await expectOk(repo, ["agents", "add", "codex", "--model", "gpt-5.5"]);
    const after = repo.read(".ari/config.json");
    expect(after.split("\n").slice(0, 3)).toEqual(before.split("\n").slice(0, 3));
    expect(after).toContain('\n    "$schema": "./node_modules/@r5n/ariadne/schema.json",\n');
    expect(after).toContain('\n            "model": "gpt-5.5"');
    expect({ ...config(), agents: {} }).toEqual(JSON.parse(before));

    expect((await ariJson<Change>(repo, ["agents", "add", "codex", "--model", "gpt-5.5"])).action).toBe("unchanged");
    expect(repo.read(".ari/config.json")).toBe(after);
  });

  test("refuses to replace an agent of the same name, an unknown preset and an unknown role", async () => {
    await expectOk(repo, ["agents", "add", "claude"]);
    const before = repo.read(".ari/config.json");

    const taken = await ari(repo, ["agents", "add", "claude", "--model", "opus", "--json"]);
    expect(taken.exitCode).toBe(1);
    expect(JSON.parse(taken.stdout).error).toMatchObject({
      message: "agents.claude already exists with other settings",
    });
    const preset = await ari(repo, ["agents", "add", "aider"]);
    expect([preset.exitCode, preset.stderr.includes('ari has no agent preset "aider"')]).toEqual([2, true]);
    const role = await ari(repo, ["agents", "add", "gemini", "--role", "admin"]);
    expect([role.exitCode, role.stderr.includes('Unknown role "admin"')]).toEqual([2, true]);
    const name = await ari(repo, ["agents", "add", "gemini", "--name", "Gemini"]);
    expect(name.exitCode).toBe(1);
    expect(name.stderr).toContain("agent name must be lower-case letters and digits");
    expect(repo.read(".ari/config.json")).toBe(before);
  });

  test("refuses to write into a configuration that is already invalid", async () => {
    writeConfig({ ...config(), routing: { default: "ghost" } });
    const result = await ari(repo, ["agents", "add", "claude"]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('routing.default names agent "ghost", which agents does not define');
  });
});

describe("ari agents remove and list", () => {
  test("removes an agent, but not while the routing names it", async () => {
    await expectOk(repo, ["agents", "add", "claude"]);
    await expectOk(repo, ["agents", "add", "gemini"]);
    writeConfig({ ...config(), routing: { default: "claude", stages: { refactor: "gemini" } } });

    const refused = await ari(repo, ["agents", "remove", "gemini", "--json"]);
    expect(refused.exitCode).toBe(1);
    expect(JSON.parse(refused.stdout).error).toMatchObject({
      _tag: "InvalidConfig",
      message:
        'ari cannot remove agent "gemini": routing.stages.refactor names agent "gemini", which agents does not define',
    });

    writeConfig({ ...config(), routing: { default: "claude" } });
    expect(await ariJson<Change>(repo, ["agents", "remove", "gemini"])).toEqual({ action: "removed", name: "gemini" });
    expect(Object.keys(config().agents)).toEqual(["claude"]);
    expect((await ariJson<Change>(repo, ["agents", "remove", "gemini"])).action).toBe("unchanged");
  });

  test("lists agents with roles, models and the names of passed variables, never their values", async () => {
    await expectOk(repo, ["agents", "add", "codex", "--role", "both", "--model", "gpt-5.5"]);
    const current = config();
    current.agents.codex = { ...current.agents.codex, env: ["OPENAI_API_KEY"], timeoutSeconds: 600 };
    writeConfig({ ...current, routing: { default: "codex", review: { agent: "codex", model: "gpt-5.5-mini" } } });
    const secret = "sk-test-value-that-must-not-appear";

    const result = await ari(repo, ["agents", "list", "--json"], { env: { OPENAI_API_KEY: secret } });
    const text = await ari(repo, ["agents", "list"], { env: { OPENAI_API_KEY: secret } });

    expect(result.stdout).not.toContain(secret);
    expect(text.stdout).not.toContain(secret);
    const listing = JSON.parse(result.stdout) as Listing;
    expect(listing.agents).toEqual([
      {
        command: PRESETS.codex.command,
        env: ["OPENAI_API_KEY"],
        inheritEnv: false,
        model: "gpt-5.5",
        modelFlag: "--model",
        name: "codex",
        reviewCommand: PRESETS.codex.review,
        roles: ["task", "review"],
        timeoutSeconds: 600,
      },
    ]);
    expect(listing.routing).toEqual({
      default: { agent: "codex", model: null },
      review: { agent: "codex", model: "gpt-5.5-mini" },
      stages: {},
    });
    expect(text.stdout).toContain("routing review: codex (gpt-5.5-mini)");
  });

  test("says which agents inherit the whole environment", async () => {
    await expectOk(repo, ["agents", "add", "codex"]);
    const current = config();
    current.agents.codex = { ...current.agents.codex, inheritEnv: true };
    writeConfig(current);

    const listing = await ariJson<Listing>(repo, ["agents", "list"]);
    const text = await ari(repo, ["agents", "list"]);

    expect(listing.agents.map((agent) => agent.inheritEnv)).toEqual([true]);
    expect(text.stdout).toContain("inherits the whole environment");
  });
});

describe("ari agents detect", () => {
  test("reports binaries on PATH with their versions and runs nothing but --version", async () => {
    const bin = join(repo.parent, "agent-bin");
    const log = join(repo.parent, "detect.log");
    mkdirSync(bin);
    const shim = (name: string, body: string): void => {
      writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> '${log}'\n${body}\n`);
      chmodSync(join(bin, name), EXECUTABLE_MODE);
    };
    shim("claude", "echo '2.1.400 (Claude Code)'");
    shim("codex", "echo 'not a version' >&2; exit 2");

    const result = await ariJson<{ agents: Detected[] }>(repo, ["agents", "detect"], {
      env: { PATH: `${bin}:/usr/bin:/bin` },
    });

    expect(result.agents).toEqual([
      expect.objectContaining({
        binary: "claude",
        path: join(bin, "claude"),
        preset: "claude",
        version: "2.1.400 (Claude Code)",
      }),
      expect.objectContaining({ binary: "codex", path: join(bin, "codex"), preset: "codex", version: null }),
      expect.objectContaining({ binary: "gemini", path: null, preset: "gemini", version: null }),
    ]);
    expect(readFileSync(log, "utf8").trim().split("\n").sort()).toEqual(["claude --version", "codex --version"]);
  });

  test("starts a binary with the base set of variables, never the whole environment", async () => {
    const bin = join(repo.parent, "agent-bin");
    const seen = join(repo.parent, "detect.env");
    mkdirSync(bin);
    writeFileSync(join(bin, "claude"), `#!/bin/sh\nenv | sort > '${seen}'\necho 1.0.0\n`);
    chmodSync(join(bin, "claude"), EXECUTABLE_MODE);

    const result = await ariJson<{ agents: Detected[] }>(repo, ["agents", "detect"], {
      env: {
        ANTHROPIC_API_KEY: "anthropic-marker",
        ARI_HIDDEN: "hidden-marker",
        GIT_DIR: join(repo.parent, "elsewhere"),
        PATH: `${bin}:/usr/bin:/bin`,
      },
    });

    expect(result.agents[0]).toMatchObject({ binary: "claude", version: "1.0.0" });
    const names = readFileSync(seen, "utf8")
      .split("\n")
      .map((line) => line.split("=")[0]);
    expect(names).toContain("PATH");
    expect(names).toContain("HOME");
    for (const hidden of ["ANTHROPIC_API_KEY", "ARI_HIDDEN", "GIT_DIR", "NO_COLOR"])
      expect(names).not.toContain(hidden);
  });
});
