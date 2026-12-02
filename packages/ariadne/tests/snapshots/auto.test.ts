import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import {
  DESIGN,
  designText,
  isRoot,
  READ_ONLY,
  readEntry,
  save,
  snapshotDirectory,
  snapshotIds,
  startSdlc,
  TASK,
  WRITABLE,
} from "./helpers";

type Approved = { by: string; id: string; stage: string | null; snapshot?: string };
type Done = Record<string, unknown> & { outcome: string; snapshot?: string };

const APPROVE_KEYS = ["by", "id", "stage"];
const DONE_KEYS = ["attempts", "budget", "gates", "next", "outcome", "sleep", "stage", "task"];

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo();
  repo.write("src/app.txt", "v1\n");
  await repo.commitAll("base");
});

afterEach(() => {
  if (existsSync(snapshotDirectory(repo))) chmodSync(snapshotDirectory(repo), WRITABLE);
  repo.dispose();
});

function preCompact(): ReturnType<typeof ari> {
  return ari(repo, ["hook", "claude", "pre-compact"], { stdin: JSON.stringify({ cwd: repo.root }) });
}

function journal(): string[] {
  const path = join(repo.root, ".git", "ari", "journal", `${TASK}.jsonl`);
  return existsSync(path)
    ? readFileSync(path, "utf8")
        .split("\n")
        .filter((line) => line.length > 0)
    : [];
}

function sealDirectory(): void {
  mkdirSync(snapshotDirectory(repo), { recursive: true });
  chmodSync(snapshotDirectory(repo), READ_ONLY);
}

async function approvedDesign(): Promise<void> {
  repo.write(DESIGN, designText("v1"));
  await expectOk(repo, ["approve", TASK]);
}

describe("snapshots after ari approve", () => {
  test("saves the design as it was approved and names the entry in the result", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));

    const approved = await ariJson<Approved>(repo, ["approve", TASK]);
    const text = await ari(repo, ["approve", TASK]);

    expect(approved).toMatchObject({ by: "Ari Tester", id: TASK, stage: "design" });
    expect(approved.snapshot).toBeDefined();
    expect(snapshotIds(repo)).toEqual([approved.snapshot ?? ""]);
    expect(readEntry(repo, approved.snapshot ?? "")).toMatchObject({
      artifacts: [{ file: { content: designText("v1") }, path: DESIGN }],
      kind: "save",
      trigger: "approve",
    });
    expect(text.stdout).toBe(`Approved stage design of "${TASK}" as Ari Tester\n`);
  });

  test("prints the entry in text mode when one was written", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));

    const text = await ari(repo, ["approve", TASK]);

    expect(text.stdout).toBe(
      `Approved stage design of "${TASK}" as Ari Tester\nSnapshot ${snapshotIds(repo)[0]} saved\n`,
    );
  });

  test("adds nothing to the result when the same plan was saved already", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    await save(repo);

    const approved = await ariJson<Approved>(repo, ["approve", TASK]);

    expect(Object.keys(approved).sort()).toEqual(APPROVE_KEYS);
    expect(snapshotIds(repo)).toHaveLength(1);
  });

  test("keeps the result exactly as it was when snapshots.auto is off", async () => {
    repo.write(".ari/config.json", JSON.stringify({ snapshots: { auto: false } }));
    await repo.commitAll("no automatic snapshots");
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));

    const approved = await ariJson<Approved>(repo, ["approve", TASK]);

    expect(Object.keys(approved).sort()).toEqual(APPROVE_KEYS);
    expect(snapshotIds(repo)).toEqual([]);
    expect((await save(repo)).saved).toBe(true);
  });

  test.skipIf(isRoot())("approves and warns when the snapshot cannot be written", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    sealDirectory();

    const approved = await ari(repo, ["approve", TASK, "--json"]);

    expect(approved.exitCode).toBe(0);
    expect(Object.keys(JSON.parse(approved.stdout) as Approved).sort()).toEqual(APPROVE_KEYS);
    expect(approved.stderr).toContain(`ari could not save a snapshot of task "${TASK}"`);
    expect(JSON.parse(repo.read(`.ari/tasks/${TASK}.json`)).approvals).toHaveLength(1);
  });
});

describe("snapshots when ari done advances a stage", () => {
  test("saves the plan at the new stage and names the entry in the result", async () => {
    await startSdlc(repo);
    await approvedDesign();

    const done = await ariJson<Done>(repo, ["done"]);

    expect(done).toMatchObject({ outcome: "advanced", stage: "design" });
    const ids = snapshotIds(repo);
    expect(ids).toHaveLength(2);
    expect(done.snapshot).toBe(ids[1]);
    expect(readEntry(repo, done.snapshot ?? "")).toMatchObject({
      record: { stage: 1, stageName: "implement", status: "active" },
      trigger: "stage",
    });
    expect((await ari(repo, ["snapshot", "show", done.snapshot ?? ""])).stdout).toContain("stage implement (2)");
  });

  test("says so in text mode", async () => {
    await startSdlc(repo);
    await approvedDesign();

    const text = await ari(repo, ["done"]);

    expect(text.stdout).toContain(`Snapshot ${snapshotIds(repo).at(-1)} saved`);
  });

  test("leaves the result alone when the stage fails, and when the task is done", async () => {
    await startSdlc(repo, { pack: "basic" });
    const failed = await ari(repo, ["done", "--json"]);
    repo.write("src/done.txt", "done\n");
    const finished = await ari(repo, ["done", "--json"]);

    expect(failed.exitCode).toBe(1);
    expect(Object.keys(JSON.parse(failed.stdout) as Done).sort()).toEqual(DONE_KEYS);
    expect(Object.keys(JSON.parse(finished.stdout) as Done).sort()).toEqual(DONE_KEYS);
    expect(snapshotIds(repo)).toEqual([]);
  });

  test("keeps the result exactly as it was when snapshots.auto is off", async () => {
    repo.write(".ari/config.json", JSON.stringify({ snapshots: { auto: false } }));
    await repo.commitAll("no automatic snapshots");
    await startSdlc(repo);
    await approvedDesign();

    const done = await ariJson<Done>(repo, ["done"]);

    expect(done.outcome).toBe("advanced");
    expect(Object.keys(done).sort()).toEqual(DONE_KEYS);
    expect(snapshotIds(repo)).toEqual([]);
  });

  test.skipIf(isRoot())("advances and warns when the snapshot cannot be written", async () => {
    await startSdlc(repo);
    await approvedDesign();
    sealDirectory();

    const done = await ari(repo, ["done", "--json"]);

    expect(done.exitCode).toBe(0);
    expect(JSON.parse(done.stdout)).toMatchObject({ outcome: "advanced" });
    expect(Object.keys(JSON.parse(done.stdout) as Done).sort()).toEqual(DONE_KEYS);
    expect(done.stderr).toContain(`ari could not save a snapshot of task "${TASK}"`);
  });
});

describe("snapshots before the context is compacted", () => {
  test("saves the plan of the active task, and still records the compaction", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));

    const result = await preCompact();

    expect(result).toMatchObject({ exitCode: 0, stderr: "", stdout: "" });
    const [id = ""] = snapshotIds(repo);
    expect(readEntry(repo, id)).toMatchObject({ artifacts: [{ path: DESIGN }], task: TASK, trigger: "pre-compact" });
    expect(journal().some((line) => line.includes('"type":"compact"'))).toBe(true);
  });

  test("saves the context the agent had, before the compaction is journaled", async () => {
    await startSdlc(repo);

    await preCompact();

    const [id = ""] = snapshotIds(repo);
    expect(readEntry(repo, id).context.text).not.toContain("compact");
  });

  test("writes nothing when no task is active, and when snapshots.auto is off", async () => {
    expect(await preCompact()).toMatchObject({ exitCode: 0, stderr: "", stdout: "" });
    repo.write(".ari/config.json", JSON.stringify({ snapshots: { auto: false } }));
    await repo.commitAll("no automatic snapshots");
    await startSdlc(repo);

    expect(await preCompact()).toMatchObject({ exitCode: 0, stderr: "", stdout: "" });

    expect(snapshotIds(repo)).toEqual([]);
  });

  test.skipIf(isRoot())(
    "warns and allows when the directory cannot be written, instead of failing the hook",
    async () => {
      await startSdlc(repo);
      sealDirectory();

      const result = await preCompact();

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain(`ari could not save a snapshot of task "${TASK}"`);
      expect(journal().some((line) => line.includes('"type":"compact"'))).toBe(true);
      expect(snapshotIds(repo)).toEqual([]);
    },
  );

  test("saves anyway when an unreadable entry lies in the history", async () => {
    await startSdlc(repo);
    mkdirSync(snapshotDirectory(repo), { recursive: true });
    repo.write(".git/ari/snapshots/20200101T000000000Z.json", "{ not json");

    const result = await preCompact();

    expect(result).toMatchObject({ exitCode: 0, stderr: "", stdout: "" });
    expect(snapshotIds(repo)).toHaveLength(2);
  });
});
