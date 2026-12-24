import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { ari, cliEnv, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { gitShim } from "../helpers/run-queue";

const repo = perTestRepo(() =>
  seededRepo({ "src/app.ts": "a\n", "src/locked.txt": "frozen\n" }, { initialise: false }),
);

const EVENTS = [
  ["after-tool", (root: string) => ({ cwd: root, tool_input: { file_path: join(root, "src/app.ts") } })],
  ["before-shell", (root: string) => ({ cwd: root, tool_input: { command: "ls src" }, tool_name: "Bash" })],
  ["session-start", (root: string) => ({ cwd: root, source: "startup" })],
] as const;

async function hookWithShim(event: string, payload: object, shimDirectory: string) {
  return ari(repo, ["hook", "claude", event], {
    env: { PATH: `${shimDirectory}:${cliEnv(repo).PATH}` },
    stdin: JSON.stringify(payload),
  });
}

describe("a hook in a git repository that no ancestor governs with .ari", () => {
  test.each(EVENTS)("%s allows and starts no git process", async (event, payload) => {
    const shim = gitShim(repo);
    const result = await hookWithShim(event, payload(repo.root), shim.directory);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("");
    expect(shim.calls()).toEqual([]);
  });
});

describe("a hook in a repository with .ari", () => {
  test("still resolves its project through git and guards a locked file", async () => {
    await expectOk(repo, ["install"]);
    await startedTask(repo, {
      checks: { app: { run: "test -f src/app.ts" } },
      criteria: [{ checks: ["app"], id: "AC-1", text: "The app exists" }],
      lock: ["src/locked.txt"],
      scope: ["src/**"],
      title: "Guard the lock",
    });
    const shim = gitShim(repo);
    const payload = { cwd: repo.root, tool_input: { file_path: join(repo.root, "src/locked.txt") } };
    const result = await hookWithShim("before-edit", payload, shim.directory);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision).toBe("deny");
    expect(shim.calls().length).toBeGreaterThan(0);
  });
});
