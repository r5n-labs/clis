import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
  snapshotLockPath,
  startSdlc,
  TASK,
  writeEntry,
} from "./helpers";

type Child = Bun.Subprocess<"ignore", "pipe", "pipe">;
type Finished = { exitCode: number; output: string; report: Restored | null };

const SETTLE_MS = 500;
const FAILURE = 1;
const OUTSIDE = "OUTSIDE-CONTENT\n";
const NEXT_DESIGN = `.ari/designs/${TASK}.next.md`;

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

function holdSnapshotLock(): () => void {
  const lock = snapshotLockPath(repo);
  mkdirSync(dirname(lock), { recursive: true });
  writeFileSync(lock, `${process.pid}`);
  return () => rmSync(lock, { force: true });
}

function startRestore(id: string): Child {
  return spawnAri(repo, ["memory", "--restore", id, "--json"]);
}

async function finish(child: Child): Promise<Finished> {
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  const report = exitCode === 0 ? (JSON.parse(stdout) as Restored) : null;
  return { exitCode, output: `${stderr}${stdout}`, report };
}

async function untilChildrenWaitForTheLock(id: string): Promise<void> {
  const probe = await finish(spawnAri(repo, ["memory", "--restore", id, "--dry-run", "--json"]));
  expect(probe.exitCode, probe.output).toBe(0);
  await Bun.sleep(SETTLE_MS);
}

function afterThePlan(act: () => void): Clock {
  return () => {
    act();
    return systemClock();
  };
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

async function twoDesigns(): Promise<string> {
  repo.write(
    ".ari/packs/two-designs.yaml",
    [
      "name: two-designs",
      "stages:",
      "  - name: write",
      "    instruction: Write {id}.",
      "    gates:",
      '      - { kind: artifact, path: ".ari/designs/{id}.md", minBytes: 1 }',
      '      - { kind: artifact, path: ".ari/designs/{id}.next.md", minBytes: 1 }',
      "",
    ].join("\n"),
  );
  await repo.commitAll("pack");
  await startSdlc(repo, { pack: "two-designs" });
  repo.write(DESIGN, designText("v1"));
  repo.write(NEXT_DESIGN, designText("next v1"));
  const saved = await save(repo);
  expect(saved.artifacts).toEqual([DESIGN, NEXT_DESIGN]);
  repo.write(DESIGN, designText("v2"));
  repo.write(NEXT_DESIGN, designText("next v2"));
  return saved.id;
}

function replaceWithLink(path: string): void {
  writeFileSync(join(repo.parent, "outside.md"), OUTSIDE);
  rmSync(join(repo.root, path));
  symlinkSync(join(repo.parent, "outside.md"), join(repo.root, path));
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
    await untilChildrenWaitForTheLock(first);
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
    await untilChildrenWaitForTheLock(first);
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
    await untilChildrenWaitForTheLock(first);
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

  test("logs the bytes an editor wrote after the plan as the ones the restore replaced", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    repo.write(DESIGN, designText("v2"));
    const clock = afterThePlan(() => repo.write(DESIGN, designText("edited")));

    const restored = await restoreSnapshot(repo.root, saved.id, { clock });

    expect(restored.written).toEqual([
      { before: sha256Hex(designText("edited")), path: DESIGN, sha256: sha256Hex(designText("v1")) },
    ]);
    expect(restoreLog().map((entry) => entry.written.map(({ before }) => before?.content))).toEqual([
      [designText("edited")],
    ]);
    expect(repo.read(DESIGN)).toBe(designText("v1"));
  });

  test("writes a design that an entry names twice once, as it reads the bytes again right before each write", async () => {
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
    expect(restoreLog().map((entry) => entry.written.map(({ before }) => before?.content))).toEqual([
      [designText("v2")],
    ]);
    expect(repo.read(DESIGN)).toBe(designText("v1"));
  });

  test("leaves a design alone when an editor wrote after the plan the very bytes that the entry holds", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    repo.write(DESIGN, designText("v2"));
    const clock = afterThePlan(() => repo.write(DESIGN, designText("v1")));

    const restored = await restoreSnapshot(repo.root, saved.id, { clock });

    expect(restored).toMatchObject({ ledger: null, notice: null, unchanged: [DESIGN], written: [] });
    expect(restoreLog()).toEqual([]);
    expect(snapshotIds(repo)).toEqual([saved.id]);
  });

  test("stops at the design that became a symbolic link after the plan, and logs the files written before it", async () => {
    const id = await twoDesigns();
    const clock = afterThePlan(() => replaceWithLink(NEXT_DESIGN));

    const failure = await restoreSnapshot(repo.root, id, { clock }).catch((error: unknown) => error);

    const [logged] = restoreLog();
    expect(restoreLog()).toHaveLength(1);
    expect(logged).toMatchObject({ restores: id, written: [{ path: DESIGN }] });
    expect(logged?.written[0]?.before?.content).toBe(designText("v2"));
    expect(failure).toMatchObject({
      hint: expect.stringContaining(`snapshot entry ${logged?.id}`),
      message: expect.stringContaining(
        `after it had written ${DESIGN}, ${NEXT_DESIGN} is a symbolic link or lies behind one`,
      ),
    });
    expect(repo.read(DESIGN)).toBe(designText("v1"));
    expect(readFileSync(join(repo.parent, "outside.md"), "utf8")).toBe(OUTSIDE);
  });

  test("writes and logs nothing when the first design became a symbolic link after the plan", async () => {
    const id = await twoDesigns();
    const clock = afterThePlan(() => replaceWithLink(DESIGN));

    const failure = await restoreSnapshot(repo.root, id, { clock }).catch((error: unknown) => error);

    expect(failure).toMatchObject({
      hint: expect.stringContaining("Nothing was changed."),
      message: expect.stringContaining(`${DESIGN} is a symbolic link or lies behind one`),
    });
    expect(restoreLog()).toEqual([]);
    expect(repo.read(NEXT_DESIGN)).toBe(designText("next v2"));
    expect(readFileSync(join(repo.parent, "outside.md"), "utf8")).toBe(OUTSIDE);
  });

  test("takes the timestamp of its log entry under the lock, so the ids follow the order of the commits", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    repo.write(DESIGN, designText("v2"));
    const lockHeldAtRead: boolean[] = [];
    const clock: Clock = () => {
      lockHeldAtRead.push(existsSync(snapshotLockPath(repo)));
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
