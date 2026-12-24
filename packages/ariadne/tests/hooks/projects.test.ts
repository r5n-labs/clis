import { beforeEach, describe, expect, jest, test } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { evaluateHook } from "../../src/services/hooks/policy";
import { hookAdapter } from "../../src/services/hooks/registry";
import { ari, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";

const CLAUDE = hookAdapter("claude");

const TASK = "add-the-feature";
const CONTRACT = `.ari/tasks/${TASK}.md`;
const AGENT_HOOK_TIMEOUT_MILLISECONDS = 30_000;

const repo = perTestRepo(() =>
  seededRepo({ "src/app.ts": "a\n", "src/locked.txt": "frozen\n", "docs/guide.md": "guide\n" }, { initialise: false }),
);

beforeEach(async () => {
  await expectOk(repo, ["install"]);
  await startedTask(repo, {
    checks: { app: { run: "test -f src/app.ts" } },
    criteria: [{ checks: ["app"], id: "AC-1", text: "The app exists" }],
    lock: ["src/locked.txt"],
    scope: ["src/**"],
    title: "Add the feature",
  });
});

async function edit(path: string, cwd = repo.root): Promise<string> {
  const input = { command: null, cwd, event: "before-edit" as const, paths: [path], tool: null };
  return (await evaluateHook(input, CLAUDE)).decision.kind;
}

async function shell(command: string): Promise<string> {
  const input = { command, cwd: repo.root, event: "before-shell" as const, paths: [], tool: null };
  return (await evaluateHook(input, CLAUDE)).decision.kind;
}

describe("a nested .git directory", () => {
  test.each([
    ["an empty directory", (at: string) => Promise.resolve(void mkdirSync(join(repo.root, at, ".git")))],
    ["a real repository", (at: string) => repo.git("init", "--quiet", at).then(() => undefined)],
  ] as const)("%s releases neither locked files nor ari's records", async (_name, plant) => {
    await plant("src");
    await plant(".ari");

    expect(await edit("src/locked.txt")).toBe("deny");
    expect(await edit(".ari/config.json")).toBe("deny");
    expect(await shell("rm src/locked.txt")).toBe("deny");
    expect(await edit("src/app.ts")).toBe("allow");
    const stop = { command: null, cwd: join(repo.root, "src"), event: "stop" as const, paths: [], tool: null };
    expect((await evaluateHook(stop, CLAUDE)).decision.kind).toBe("block");
  });
});

describe("an edit", () => {
  test("belongs to the project of its path, wherever the agent works", async () => {
    const gone = join(repo.root, "src/gone");
    for (const cwd of [repo.parent, gone]) {
      expect(await edit(join(repo.root, "docs/guide.md"), cwd)).toBe("deny");
      expect(await edit(join(repo.root, "src/app.ts"), cwd)).toBe("allow");
    }
  });

  test.each([".git/hooks/pre-commit", ".git/ari/active.json", ".git/config"])(
    "may not change %s, which git and ari own",
    async (path) => {
      expect(await edit(path)).toBe("deny");
    },
  );
});

describe("a contract ari cannot read", () => {
  test("stops every write except the one that repairs it", async () => {
    repo.write(CONTRACT, "no front matter\n");

    expect(await edit("src/app.ts")).toBe("deny");
    expect(await edit(CONTRACT)).toBe("allow");
    expect(await shell("echo x > src/app.ts")).toBe("deny");
    expect(await shell("bash -c 'rm -rf .ari'")).toBe("deny");
    expect(await shell("git status")).toBe("allow");
  });
});

describe("a repository git cannot read", () => {
  test.each([
    [".git/HEAD", "garbage\n"],
    [".git/index", "garbage\n"],
  ])("with a damaged %s stops removals as well as edits", async (file, text) => {
    repo.write(file, text);

    expect(await edit("docs/guide.md")).toBe("deny");
    expect(await shell("rm docs/guide.md")).toBe("deny");
    expect(await shell("rm src/locked.txt")).toBe("deny");
    expect(await shell("rm .ari/config.json")).toBe("deny");
    expect(await shell("cat docs/guide.md")).toBe("allow");
  });
});

describe("a path whose first component starts with two dots", () => {
  test("is inside the project", async () => {
    expect(await edit("..notes/plan.md")).toBe("deny");
    expect(await shell("echo x > ..notes/plan.md")).toBe("deny");
  });
});

describe("the contract of the active task", () => {
  test("an edit that no amendment recorded stops other edits, and 'ari scope' refuses it", async () => {
    repo.write(CONTRACT, repo.read(CONTRACT).replace("src/**", "**"));

    expect(await edit("docs/guide.md")).toBe("deny");
    expect(await edit("src/app.ts")).toBe("deny");
    expect(await shell("echo x > docs/guide.md")).toBe("deny");
    expect(await edit(CONTRACT)).toBe("allow");

    repo.write("docs/guide.md", "changed\n");
    await repo.git("add", "docs/guide.md");
    const staged = await ari(repo, ["scope", "--staged"]);
    expect(staged.exitCode).toBe(1);

    await repo.git("reset", "--quiet");
    repo.write("docs/guide.md", "guide\n");
    await expectOk(repo, ["approve", TASK, "--contract", "--reason", "Document it"]);
    expect(await edit("docs/guide.md")).toBe("allow");
  });

  test("cannot be deleted to switch enforcement off", async () => {
    rmSync(join(repo.root, CONTRACT));

    expect(await edit("docs/guide.md")).toBe("deny");
    expect(await shell("rm src/locked.txt")).toBe("deny");
    await repo.git("add", "--all");
    const staged = await ari(repo, ["scope", "--staged"]);
    expect(staged.exitCode).toBe(1);
    expect(staged.stderr).toContain(`the contract of the active task "${TASK}" is missing`);
  });
});

describe("a decision that takes too long", () => {
  test("denies with a retry reason instead of letting the agent's hook timeout pass the command", async () => {
    const input = { command: "rm src/app.ts", cwd: repo.root, event: "before-shell" as const, paths: [], tool: null };
    jest.useFakeTimers();
    try {
      const outcome = evaluateHook(input, CLAUDE);
      jest.advanceTimersByTime(AGENT_HOOK_TIMEOUT_MILLISECONDS - 1);
      expect(await outcome).toEqual({
        decision: { kind: "deny", reason: "ari could not check this in time; retry the command" },
        expired: true,
        warning: "ari hook ran out of time",
      });
    } finally {
      jest.useRealTimers();
    }
  });
});
