import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TaskRecord } from "../../src/domain/types";
import { unwrapped } from "../helpers/approve-prompt";
import { designStage, REASON } from "../helpers/approve-tasks";
import { type AriResult, ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { featureContract, featureDesign, featureTask } from "../helpers/run";

const LINKED = "linked";
const LINKED_APPROVER = "Linked Tester";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function linkedPath(...parts: string[]): string {
  return join(repo.parent, LINKED, ...parts);
}

function recordIn(root: string, id: string): TaskRecord {
  return JSON.parse(readFileSync(join(root, ".ari", "tasks", `${id}.json`), "utf8")) as TaskRecord;
}

async function inLinked(args: readonly string[]): Promise<AriResult> {
  const result = await ari(repo, args, { cwd: linkedPath() });
  if (result.exitCode !== 0) throw new Error(`ari ${args.join(" ")} exited ${result.exitCode}: ${result.stderr}`);
  return result;
}

async function linkedTask(): Promise<string> {
  const id = await featureTask(repo, featureContract());
  await repo.commitAll(`ready ${id}`);
  await repo.git("worktree", "add", "--quiet", "-b", LINKED, linkedPath());
  await inLinked(["task", id, "--start"]);
  return id;
}

describe("ari approve records in the worktree that holds the task", () => {
  test("approves from the main checkout a stage of a task that a linked worktree holds, as its user", async () => {
    const id = await linkedTask();
    writeFileSync(linkedPath(".ari", "designs", `${id}.md`), featureDesign());
    await repo.git("config", "extensions.worktreeConfig", "true");
    await repo.gitIn(linkedPath(), "config", "--worktree", "user.name", LINKED_APPROVER);
    const before = { record: repo.read(`.ari/tasks/${id}.json`), status: await repo.git("status", "--porcelain") };

    const result = await ari(repo, ["approve", id, "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ by: LINKED_APPROVER, id, stage: "design" });
    expect(unwrapped(result.stderr)).toContain(unwrapped(`Worktree ${linkedPath()} Approve this stage? [y/N]`));
    expect(recordIn(linkedPath(), id).approvals).toEqual([
      expect.objectContaining({ by: LINKED_APPROVER, stage: "design" }),
    ]);
    expect({ record: repo.read(`.ari/tasks/${id}.json`), status: await repo.git("status", "--porcelain") }).toEqual(
      before,
    );
  });

  test("answers and accepts a contract there as well", async () => {
    const id = await linkedTask();
    const contract = linkedPath(".ari", "tasks", `${id}.md`);
    await inLinked(["task", id, "--block", "Which format?"]);

    const answered = await ari(repo, ["approve", id, "--answer", "Plain", "--json"]);

    expect(answered.exitCode).toBe(0);
    expect(recordIn(linkedPath(), id).status).toBe("active");

    writeFileSync(contract, readFileSync(contract, "utf8").replace('"src/**"', '"src/**","docs/**"'));
    const accepted = await ari(repo, ["approve", id, "--contract", "--reason", REASON, "--json"]);

    expect(accepted.exitCode).toBe(0);
    expect(JSON.parse(accepted.stdout)).toMatchObject({ id, reason: REASON, status: "active" });
    expect(recordIn(linkedPath(), id).history.at(-1)?.type).toBe("amended");
    expect(recordIn(repo.root, id).status).toBe("ready");
  });

  test("shows no worktree when the current one holds the task", async () => {
    const id = await designStage(repo);

    const result = await ari(repo, ["approve", id, "--json"]);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).not.toContain("Worktree");
    expect(recordIn(repo.root, id).approvals).toHaveLength(1);
  });
});
