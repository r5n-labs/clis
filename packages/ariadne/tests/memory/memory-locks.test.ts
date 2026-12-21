import { describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { sha256Hex } from "../../src/domain/hash";
import { parseEntry, serialiseEntry } from "../../src/domain/knowledge";
import { stateDirectory } from "../../src/services/store";
import { ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { DESIGN, designText, type Restored, readEntry, save, snapshotIds, startSdlc } from "../snapshots/helpers";
import { addEntries, entry, ledgerIds } from "./helpers";

const SLEEP_LOCK = "sleep.ledger.lock";
const SNAPSHOT_LOCK = "snapshots.lock";
const SLEEP_LOCK_HELD = "Another ari process is still changing the sleep ledger";
const HEAD_START_MS = 3000;

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

async function holdLock(name: string): Promise<string> {
  const path = join(await stateDirectory(repo.root), "locks", name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${process.pid}`);
  return path;
}

function knowledgeFile(id: string): string {
  return `.ari/knowledge/${id}.md`;
}

describe("archive and unarchive of a committed entry", () => {
  test("wait for the sleep lock and change nothing when it stays held", async () => {
    addEntries(
      repo,
      entry({ id: "active-fact", text: "Builds use Bun." }),
      entry({ id: "archived-fact", status: "archived", text: "Builds used npm." }),
    );
    const before = [repo.read(knowledgeFile("active-fact")), repo.read(knowledgeFile("archived-fact"))];
    const lock = await holdLock(SLEEP_LOCK);

    const [archived, unarchived] = await Promise.all([
      ari(repo, ["memory", "active-fact", "--archive"]),
      ari(repo, ["memory", "archived-fact", "--unarchive"]),
    ]).finally(() => rmSync(lock, { force: true }));

    for (const result of [archived, unarchived]) {
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(SLEEP_LOCK_HELD);
    }
    expect([repo.read(knowledgeFile("active-fact")), repo.read(knowledgeFile("archived-fact"))]).toEqual(before);
  });

  test("unarchive reads the entry only once it holds the lock, so an edit made meanwhile is kept", async () => {
    addEntries(repo, entry({ id: "port-fact", status: "archived", text: "The database listens on port 5432." }));
    const lock = await holdLock(SLEEP_LOCK);

    const waiting = ari(repo, ["memory", "port-fact", "--unarchive"]);
    await Bun.sleep(HEAD_START_MS);
    const edited = entry({ id: "port-fact", status: "archived", text: "The database listens on port 6543." });
    repo.write(knowledgeFile("port-fact"), serialiseEntry(edited));
    rmSync(lock, { force: true });
    const result = await waiting;

    expect(result.exitCode).toBe(0);
    expect(parseEntry("port-fact", repo.read(knowledgeFile("port-fact")))).toMatchObject({
      status: "active",
      supersededBy: null,
      text: "The database listens on port 6543.",
    });
  });
});

describe("superseding a committed entry", () => {
  test("a note checks the old entry again once it holds the sleep lock, so an archive made meanwhile refuses it", async () => {
    const old = entry({ id: "port-fact", text: "The database listens on port 5432." });
    addEntries(repo, old);
    const lock = await holdLock(SLEEP_LOCK);

    const waiting = ari(repo, [
      "note",
      "--global",
      "--supersedes",
      "port-fact",
      "The database listens on port 6543.",
      "--json",
    ]);
    await Bun.sleep(HEAD_START_MS);
    repo.write(knowledgeFile("port-fact"), serialiseEntry({ ...old, status: "archived" }));
    rmSync(lock, { force: true });
    const result = await waiting;

    expect(result.exitCode, result.stderr).toBe(1);
    expect(JSON.parse(result.stdout).error).toMatchObject({
      _tag: "KnowledgeArchived",
      message: 'Knowledge entry "port-fact" is already archived',
    });
    expect(readdirSync(join(repo.root, ".ari", "knowledge"))).toEqual(["port-fact.md"]);
    expect(ledgerIds(repo)).toEqual([]);
  });

  test("--archive --superseded-by reads the successor once it holds the sleep lock, so one archived meanwhile refuses it", async () => {
    const successor = entry({ id: "port-6543", text: "The database listens on port 6543." });
    addEntries(repo, entry({ id: "port-5432", text: "The database listens on port 5432." }), successor);
    const before = repo.read(knowledgeFile("port-5432"));
    const lock = await holdLock(SLEEP_LOCK);

    const waiting = ari(repo, ["memory", "port-5432", "--archive", "--superseded-by", "port-6543", "--json"]);
    await Bun.sleep(HEAD_START_MS);
    const retired = serialiseEntry({ ...successor, status: "archived" });
    repo.write(knowledgeFile("port-6543"), retired);
    rmSync(lock, { force: true });
    const result = await waiting;

    expect(result.exitCode, result.stderr).toBe(1);
    expect(JSON.parse(result.stdout).error).toMatchObject({
      _tag: "KnowledgeArchived",
      message: 'Knowledge entry "port-6543" is archived, so it cannot supersede "port-5432"',
    });
    expect([repo.read(knowledgeFile("port-5432")), repo.read(knowledgeFile("port-6543"))]).toEqual([before, retired]);
  });
});

describe("a snapshot restore", () => {
  test("plans its writes inside the snapshot lock, so a design that was put back meanwhile is left alone", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    repo.write(DESIGN, designText("v2"));
    const lock = await holdLock(SNAPSHOT_LOCK);

    const waiting = ariJson<Restored>(repo, ["memory", "--restore", saved.id]);
    await Bun.sleep(HEAD_START_MS);
    repo.write(DESIGN, designText("v1"));
    rmSync(lock, { force: true });
    const restored = await waiting;

    expect(restored).toMatchObject({ ledger: null, notice: null, unchanged: [DESIGN], written: [] });
    expect(snapshotIds(repo)).toEqual([saved.id]);
    expect(repo.read(DESIGN)).toBe(designText("v1"));
  });

  test("logs the bytes that the design held when the lock was taken", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    repo.write(DESIGN, designText("v2"));
    const lock = await holdLock(SNAPSHOT_LOCK);

    const waiting = ariJson<Restored>(repo, ["memory", "--restore", saved.id]);
    await Bun.sleep(HEAD_START_MS);
    repo.write(DESIGN, designText("v3"));
    rmSync(lock, { force: true });
    const restored = await waiting;

    expect(restored.written).toEqual([
      { before: sha256Hex(designText("v3")), path: DESIGN, sha256: sha256Hex(designText("v1")) },
    ]);
    expect(repo.read(DESIGN)).toBe(designText("v1"));
    const [, logged = ""] = snapshotIds(repo);
    expect(readEntry(repo, logged)).toMatchObject({
      kind: "restore",
      restores: saved.id,
      written: [{ before: { content: designText("v3") }, path: DESIGN }],
    });
  });
});
