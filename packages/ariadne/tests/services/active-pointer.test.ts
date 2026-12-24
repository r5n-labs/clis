import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  clearActive,
  contractFile,
  readActive,
  readRecord,
  stateDirectory,
  writeActive,
} from "../../src/services/store";
import { POINTER_NOT_RESTORED, startTask } from "../../src/services/workflow";
import { ari, CLI_ENTRY, cliEnv, exitCodeOf } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { AT, type ContractFields, clock, readyContract } from "../helpers/tasks";

const STORE_MODULE = join(import.meta.dir, "..", "..", "src", "services", "store.ts");
const READ_ONLY = 0o555;
const WRITABLE = 0o755;
const LOCK_DIRECTORY = "locks";
const EARLIER = "2026-11-28T09:00:00.000Z";
const RECORD_FAILURE = "the record disk is full";
const POINTER_FAILURE = "the pointer disk is full";

const repo = perTestRepo(() => createRepo());

beforeEach(async () => {
  repo.write("src/app.txt", "v1\n");
  await repo.commitAll("base");
});

function fields(title: string): ContractFields {
  return {
    checks: { works: { run: "true" } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "It works" }],
    pack: "basic",
    scope: ["src/**"],
    title,
  };
}

async function readyTasks(...titles: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const title of titles) ids.push(await readyContract(repo, fields(title)));
  await repo.commitAll("tasks");
  return ids;
}

function status(id: string): string {
  return readRecord(repo.root, id).status;
}

async function withReadOnly(directory: string, use: () => Promise<void>): Promise<void> {
  chmodSync(directory, READ_ONLY);
  try {
    await use();
  } finally {
    chmodSync(directory, WRITABLE);
  }
}

function doneThenStart(finished: string, started: string, report: string): string {
  return `
    import { writeFileSync } from "node:fs";
    import { mock } from "bun:test";
    const original = { ...(await import(${JSON.stringify(STORE_MODULE)})) };
    let raced = false;
    mock.module(${JSON.stringify(STORE_MODULE)}, () => ({
      ...original,
      updateRecord: (...args) => {
        const record = original.updateRecord(...args);
        if (raced || record.id !== ${JSON.stringify(finished)} || record.status !== "done") return record;
        raced = true;
        const start = Bun.spawnSync([process.execPath, ${JSON.stringify(CLI_ENTRY)}, "task", ${JSON.stringify(started)}, "--start"], {
          cwd: process.cwd(),
          env: process.env,
        });
        writeFileSync(${JSON.stringify(report)}, JSON.stringify({ exitCode: start.exitCode, stderr: start.stderr.toString() }));
        return record;
      },
    }));
    process.argv = [process.execPath, "ari", "done"];
    await import(${JSON.stringify(CLI_ENTRY)});
  `;
}

function withFailingStore(argv: readonly string[], overrides: string): string {
  return `
    import { mock } from "bun:test";
    const original = { ...(await import(${JSON.stringify(STORE_MODULE)})) };
    mock.module(${JSON.stringify(STORE_MODULE)}, () => ({ ...original, ${overrides} }));
    process.argv = [process.execPath, "ari", ...${JSON.stringify(argv)}];
    await import(${JSON.stringify(CLI_ENTRY)});
  `;
}

function runWithFailingStore(
  argv: readonly string[],
  overrides: string,
): { exitCode: number; stdout: string; stderr: string } {
  const run = Bun.spawnSync([process.execPath, "--eval", withFailingStore(argv, overrides)], {
    cwd: repo.root,
    env: cliEnv(repo),
  });
  return { exitCode: exitCodeOf(run), stderr: run.stderr.toString(), stdout: run.stdout.toString() };
}

describe("the active pointer", () => {
  test("ari done keeps the pointer of a task started after it recorded its own task as done", async () => {
    const [first, second, third] = await readyTasks("first task", "second task", "third task");
    if (first === undefined || second === undefined || third === undefined) throw new Error("No tasks were created");
    await startTask(repo.root, first, { clock });
    const report = join(repo.parent, "start.json");
    const done = Bun.spawnSync([process.execPath, "--eval", doneThenStart(first, second, report)], {
      cwd: repo.root,
      env: cliEnv(repo),
    });
    expect({ exitCode: done.exitCode, stderr: done.stderr.toString() }).toMatchObject({ exitCode: 0 });
    expect(JSON.parse(readFileSync(report, "utf8"))).toMatchObject({ exitCode: 0 });

    expect(status(first)).toBe("done");
    expect(status(second)).toBe("active");
    expect(readActive(await stateDirectory(repo.root))?.task).toBe(second);
    const refused = await ari(repo, ["task", third, "--start"]);
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain(`Task "${second}" is already active in this worktree`);
    expect(status(third)).toBe("ready");
  });

  test("clearing the pointer for a task leaves a pointer that names another task", async () => {
    const state = await stateDirectory(repo.root);
    mkdirSync(state, { recursive: true });
    writeActive(state, { since: AT, task: "second-task" });
    clearActive(state, "first-task");
    expect(readActive(state)).toEqual({ since: AT, task: "second-task" });
    clearActive(state, "second-task");
    expect(readActive(state)).toBeNull();
  });

  test("a start whose pointer cannot be written leaves its task ready", async () => {
    const [first] = await readyTasks("first task");
    if (first === undefined) throw new Error("No task was created");
    const state = await stateDirectory(repo.root);
    mkdirSync(join(state, LOCK_DIRECTORY), { recursive: true });
    await withReadOnly(state, async () => {
      await expect(startTask(repo.root, first, { clock })).rejects.toThrow();
    });
    expect(status(first)).toBe("ready");
    expect(readActive(state)).toBeNull();
  });

  test("a start whose record cannot be written puts the previous pointer back", async () => {
    const [first, second] = await readyTasks("first task", "second task");
    if (first === undefined || second === undefined) throw new Error("No tasks were created");
    const state = await stateDirectory(repo.root);
    mkdirSync(state, { recursive: true });
    writeActive(state, { since: EARLIER, task: first });
    const tasks = dirname(join(repo.root, contractFile(second)));
    await withReadOnly(tasks, async () => {
      await expect(startTask(repo.root, second, { clock })).rejects.toThrow();
    });
    expect(readActive(state)).toEqual({ since: EARLIER, task: first });
    expect(status(second)).toBe("ready");
  });

  test("a start whose record and previous pointer cannot be written fails with PointerNotRestored", async () => {
    const [first, second] = await readyTasks("first task", "second task");
    if (first === undefined || second === undefined) throw new Error("No tasks were created");
    const state = await stateDirectory(repo.root);
    mkdirSync(state, { recursive: true });
    writeActive(state, { since: EARLIER, task: first });
    const overrides = `
      updateRecord: () => { throw new Error(${JSON.stringify(RECORD_FAILURE)}); },
      writeActive: (state, pointer) => {
        if (pointer.task !== ${JSON.stringify(second)}) throw new Error(${JSON.stringify(POINTER_FAILURE)});
        original.writeActive(state, pointer);
      },
    `;

    const started = runWithFailingStore(["task", second, "--start", "--json"], overrides);

    expect(started.exitCode).toBe(1);
    const { error } = JSON.parse(started.stdout) as { error: { _tag: string; message: string } };
    expect(error._tag).toBe(POINTER_NOT_RESTORED);
    expect(error.message).toContain(RECORD_FAILURE);
    expect(error.message).toContain(POINTER_FAILURE);
    expect(status(second)).toBe("ready");
  });

  test("ari done reports a task done and warns when its pointer cannot be released", async () => {
    const [first, second] = await readyTasks("first task", "second task");
    if (first === undefined || second === undefined) throw new Error("No tasks were created");
    await startTask(repo.root, first, { clock });

    const done = runWithFailingStore(
      ["done"],
      `clearActive: () => { throw new Error(${JSON.stringify(POINTER_FAILURE)}); },`,
    );

    expect({ exitCode: done.exitCode, stderr: done.stderr }).toMatchObject({ exitCode: 0 });
    expect(done.stderr).toContain(
      `Task "${first}" is done, but ari could not clear the active pointer of this worktree`,
    );
    expect(done.stderr).toContain(POINTER_FAILURE);
    expect(status(first)).toBe("done");
    const state = await stateDirectory(repo.root);
    expect(readActive(state)?.task).toBe(first);
    await startTask(repo.root, second, { clock });
    expect(readActive(state)).toEqual({ since: AT, task: second });
    expect(status(second)).toBe("active");
  });

  test("a pointer that names a ready task leaves the worktree free for another start", async () => {
    const [first, second] = await readyTasks("first task", "second task");
    if (first === undefined || second === undefined) throw new Error("No tasks were created");
    const state = await stateDirectory(repo.root);
    mkdirSync(state, { recursive: true });
    writeActive(state, { since: EARLIER, task: first });
    await startTask(repo.root, second, { clock });
    expect(readActive(state)).toEqual({ since: AT, task: second });
    expect(status(first)).toBe("ready");
    expect(status(second)).toBe("active");
  });
});
