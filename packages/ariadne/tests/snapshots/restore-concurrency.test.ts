import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { sha256Hex } from "../../src/domain/hash";
import { type Clock, systemClock } from "../../src/services/clock";
import { restoreSnapshot } from "../../src/services/snapshots/restore";
import { ari, spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  DESIGN,
  designText,
  type Entry,
  type Restored,
  readEntry,
  save,
  snapshotDirectory,
  snapshotIds,
  startSdlc,
  writeEntry,
} from "./helpers";

type Finished = { exitCode: number; output: string; report: Restored | null };

const PLANNING_MS = 1500;
const FAILURE = 1;

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

function snapshotLockPath(): string {
  return join(repo.root, ".git", "ari", "locks", "snapshots.lock");
}

function holdSnapshotLock(): () => void {
  const lock = snapshotLockPath();
  mkdirSync(dirname(lock), { recursive: true });
  writeFileSync(lock, `${process.pid}`);
  return () => rmSync(lock, { force: true });
}

function startRestore(id: string): Bun.Subprocess<"ignore", "pipe", "pipe"> {
  return spawnAri(repo, ["memory", "--restore", id, "--json"]);
}

async function finish(child: Bun.Subprocess<"ignore", "pipe", "pipe">): Promise<Finished> {
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  const report = exitCode === 0 ? (JSON.parse(stdout) as Restored) : null;
  return { exitCode, output: `${stderr}${stdout}`, report };
}

async function threeDesigns(): Promise<{ first: string; second: string }> {
  await startSdlc(repo);
  repo.write(DESIGN, designText("v1"));
  const first = await save(repo);
  repo.write(DESIGN, designText("v2"));
  const second = await save(repo);
  repo.write(DESIGN, designText("v3"));
  return { first: first.id, second: second.id };
}

function restoreLog(): Entry[] {
  return snapshotIds(repo)
    .map((id) => readEntry(repo, id))
    .filter((entry) => entry.kind === "restore");
}

describe("ari memory --restore while another process works on the snapshots", () => {
  test("refuses an entry that was pruned while the restore waited for the lock, and writes and logs nothing", async () => {
    const { first, second } = await threeDesigns();
    const release = holdSnapshotLock();
    const child = startRestore(first);
    await Bun.sleep(PLANNING_MS);
    rmSync(join(snapshotDirectory(repo), `${first}.json`));
    release();

    const finished = await finish(child);

    expect(finished.exitCode).toBe(FAILURE);
    expect(finished.output).toContain(`The snapshot history has no entry "${first}"`);
    expect(repo.read(DESIGN)).toBe(designText("v3"));
    expect(snapshotIds(repo)).toEqual([second]);
  });

  test("logs the bytes that the first of two restores at once wrote as the ones the second replaced", async () => {
    const { first, second } = await threeDesigns();
    const release = holdSnapshotLock();
    const children = [startRestore(first), startRestore(second)];
    await Bun.sleep(PLANNING_MS);
    release();

    const finished = await Promise.all(children.map(finish));

    expect(finished.map(({ exitCode }) => exitCode)).toEqual([0, 0]);
    const [earlier, later] = restoreLog();
    expect(restoreLog()).toHaveLength(2);
    expect(earlier?.written[0]?.before?.content).toBe(designText("v3"));
    expect(later?.written[0]?.before?.sha256).toBe(earlier?.written[0]?.sha256);
    expect(later?.written[0]?.before?.sha256).not.toBe(sha256Hex(designText("v3")));
    expect(repo.read(DESIGN)).toBe(designText(later?.restores === first ? "v1" : "v2"));
  });

  test("refuses the loser of two restores at once instead of pruning the only copy of what it replaced", async () => {
    repo.write(".ari/config.json", JSON.stringify({ snapshots: { keep: 2 } }));
    await repo.commitAll("keep two");
    const { first, second } = await threeDesigns();
    const release = holdSnapshotLock();
    const children = [startRestore(first), startRestore(second)];
    await Bun.sleep(PLANNING_MS);
    release();

    const finished = await Promise.all(children.map(finish));

    expect(finished.map(({ exitCode }) => exitCode).sort()).toEqual([0, FAILURE]);
    const loser = finished.find(({ exitCode }) => exitCode === FAILURE);
    expect(loser?.output).toContain("The snapshot history has no entry");
    const [logged] = restoreLog();
    expect(restoreLog()).toHaveLength(1);
    const winner = logged?.restores ?? "";
    expect(winner === first || winner === second).toBe(true);
    expect(logged?.written[0]?.before?.content).toBe(designText("v3"));
    expect(snapshotIds(repo)).toEqual([winner, logged?.id ?? ""].sort());
    expect(repo.read(DESIGN)).toBe(designText(winner === first ? "v1" : "v2"));
  });

  test("reads the bytes again before each write, as an editor could have changed them: a design that an entry names twice is written once", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    const stored = readEntry(repo, saved.id);
    writeEntry(repo, saved.id, { ...stored, artifacts: [...stored.artifacts, ...stored.artifacts] });
    repo.write(DESIGN, designText("v2"));

    const restored = await ari(repo, ["memory", "--restore", saved.id, "--json"]);

    expect(restored.exitCode, restored.stderr).toBe(0);
    const report = JSON.parse(restored.stdout) as Restored;
    expect(report.written).toEqual([
      { before: sha256Hex(designText("v2")), path: DESIGN, sha256: sha256Hex(designText("v1")) },
    ]);
    expect(report.unchanged).toEqual([DESIGN]);
    expect(restoreLog().map((entry) => entry.written.length)).toEqual([1]);
  });

  test("takes the timestamp of its log entry under the lock, so the ids follow the order of the commits", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    repo.write(DESIGN, designText("v2"));
    const lockHeldAtRead: boolean[] = [];
    const clock: Clock = () => {
      lockHeldAtRead.push(existsSync(snapshotLockPath()));
      return systemClock();
    };

    const restored = await restoreSnapshot(repo.root, saved.id, { clock });

    expect(restored.ledger).not.toBeNull();
    expect(lockHeldAtRead).toEqual([true]);
  });

  test("lets a dry run report while another process holds the lock, and still writes nothing", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    repo.write(DESIGN, designText("v2"));
    const release = holdSnapshotLock();

    const preview = await ari(repo, ["memory", "--restore", saved.id, "--dry-run", "--json"]);
    release();

    expect(preview.exitCode, preview.stderr).toBe(0);
    expect(JSON.parse(preview.stdout)).toMatchObject({ dryRun: true, ledger: null, written: [{ path: DESIGN }] });
    expect(repo.read(DESIGN)).toBe(designText("v2"));
    expect(snapshotIds(repo)).toEqual([saved.id]);
  });
});
