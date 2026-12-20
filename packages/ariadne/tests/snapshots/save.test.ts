import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hashContract } from "../../src/domain/contract";
import { sha256Hex } from "../../src/domain/hash";
import { type Clock, systemClock } from "../../src/services/clock";
import { saveSnapshot } from "../../src/services/snapshots/save";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { ESC, ESCAPES, withoutRaw } from "../helpers/memory-browser";
import { clock } from "../helpers/tasks";
import { addEntries, entry } from "../memory/helpers";
import {
  DESIGN,
  designText,
  type Entry,
  expectFailure,
  save,
  snapshotIds,
  snapshotLockPath,
  startSdlc,
  readEntry as storedEntry,
  TASK,
} from "./helpers";

type Row = {
  id: string;
  task: string;
  kind: string;
  trigger: string | null;
  reason: string | null;
  artifacts: string[];
};
type Listing = { entries: Row[]; unreadable: { id: string; problem: string }[] };
type View = { entry: Entry; integrity: { ok: boolean; problems: string[] } };

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

describe("ari memory --snapshot", () => {
  test("saves the contract, stage, design, notes and context pack of the active task, and nothing else", async () => {
    addEntries(repo, entry({ id: "design-rule", kind: "constraint", text: "Designs name the options they weighed." }));
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    await expectOk(repo, ["note", "The loader is the risk"]);
    const contract = repo.read(`.ari/tasks/${TASK}.md`);

    const saved = await save(repo, ["--reason", "Before the review"]);

    expect(saved).toMatchObject({
      artifacts: [DESIGN],
      pack: "sdlc",
      pruned: [],
      saved: true,
      stage: "design",
      status: "active",
      task: TASK,
      warnings: [],
    });
    expect(snapshotIds(repo)).toEqual([saved.id]);
    const stored = storedEntry(repo, saved.id);
    expect(stored).toMatchObject({
      artifacts: [
        { file: { content: designText("v1"), encoding: "utf8", sha256: sha256Hex(designText("v1")) }, path: DESIGN },
      ],
      contract: { sha256: hashContract(contract), text: contract },
      kind: "save",
      notes: [{ promoted: false, text: "The loader is the risk" }],
      reason: "Before the review",
      record: { pack: "sdlc", stage: 0, stageName: "design", status: "active" },
      task: TASK,
      trigger: "manual",
      version: 1,
    });
    expect(stored.context.sha256).toBe(sha256Hex(stored.context.text));
    expect(stored.context.knowledge).toEqual(["design-rule"]);
    expect(stored.context.text).toContain("The loader is the risk");
    expect(stored.context.text).toContain("Designs name the options they weighed.");
    expect(saved.context).toEqual({
      estimatedTokens: stored.context.estimatedTokens,
      knowledge: ["design-rule"],
      sha256: stored.context.sha256,
    });
    expect(Object.keys(stored).sort()).toEqual([
      "artifacts",
      "at",
      "context",
      "contract",
      "id",
      "kind",
      "notes",
      "pruned",
      "reason",
      "record",
      "task",
      "trigger",
      "version",
    ]);
  });

  test("saves the context pack that 'ari context' prints, without counting as a use of its knowledge", async () => {
    addEntries(repo, entry({ id: "design-rule", kind: "constraint", text: "Designs name the options they weighed." }));
    await startSdlc(repo);
    const saved = await save(repo);

    expect(existsSync(join(repo.root, ".git", "ari", "journal", `${TASK}.jsonl`))).toBe(false);
    const printed = await ariJson<{ text: string; sha256: string }>(repo, ["context"]);

    expect(storedEntry(repo, saved.id).context.text).toBe(printed.text);
    expect(saved.context.sha256).toBe(printed.sha256);
  });

  test("keeps the output of failed checks and the environment out of the entry", async () => {
    await startSdlc(repo, { checks: { works: { run: "echo OUTPUT-MARKER-$((7700 + 31)); exit 1" } }, pack: "basic" });
    await ari(repo, ["done"]);
    const printed = await ariJson<{ text: string }>(repo, ["context"]);
    expect(printed.text).toContain("OUTPUT-MARKER-7731");

    const saved = await save(repo);

    const text = JSON.stringify(storedEntry(repo, saved.id));
    expect(text).not.toContain("OUTPUT-MARKER-7731");
    expect(storedEntry(repo, saved.id).context.text).toContain("Last failed attempt");
    const secret = await ari(repo, ["memory", "--snapshot", "--reason", "again"], {
      env: { ARI_SNAPSHOT_SECRET: "hunter2-9981" },
    });
    expect(secret.exitCode).toBe(0);
    for (const id of snapshotIds(repo)) expect(JSON.stringify(storedEntry(repo, id))).not.toContain("hunter2-9981");
  });

  test("writes no new entry when the plan and context are the same, and says so", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const first = await save(repo);

    const again = await ari(repo, ["memory", "--snapshot"]);
    const second = await save(repo);

    expect(again.stdout).toBe(
      `Nothing changed since snapshot ${first.id} of task "${TASK}"; no new snapshot was written\n`,
    );
    expect(second).toMatchObject({ id: first.id, saved: false });
    expect(snapshotIds(repo)).toEqual([first.id]);
  });

  test("saves again once the design changed, and again when it goes back to an earlier version", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const first = await save(repo);
    repo.write(DESIGN, designText("v2"));
    const second = await save(repo);
    repo.write(DESIGN, designText("v1"));
    const third = await save(repo);

    expect([first.saved, second.saved, third.saved]).toEqual([true, true, true]);
    expect(new Set([first.id, second.id, third.id]).size).toBe(3);
    expect(snapshotIds(repo)).toHaveLength(3);
  });

  test("saves again once a task note was added", async () => {
    await startSdlc(repo);
    const first = await save(repo);
    await expectOk(repo, ["note", "A new thing was learnt"]);

    const second = await save(repo);

    expect(second).toMatchObject({ saved: true });
    expect(second.id).not.toBe(first.id);
    expect(storedEntry(repo, second.id).notes).toMatchObject([{ text: "A new thing was learnt" }]);
  });

  test("gives two entries written in the same millisecond different ids that keep their order", async () => {
    const id = await startSdlc(repo);
    const first = await saveSnapshot(repo.root, { clock, task: id });
    repo.write(DESIGN, designText("v1"));
    const second = await saveSnapshot(repo.root, { clock, task: id });

    expect([first.id, second.id]).toEqual(["20261129T100000000Z", "20261129T100000000Z-2"]);
  });

  test("takes the timestamp of its entry under the snapshot lock, so the ids follow the order of the commits", async () => {
    const id = await startSdlc(repo);
    const lockHeldAtRead: boolean[] = [];
    const lockedClock: Clock = () => {
      lockHeldAtRead.push(existsSync(snapshotLockPath(repo)));
      return systemClock();
    };

    const saved = await saveSnapshot(repo.root, { clock: lockedClock, task: id });

    expect(saved.saved).toBe(true);
    expect(lockHeldAtRead).toEqual([true]);
  });

  test("does not capture a design that is a symbolic link, and says why", async () => {
    await startSdlc(repo);
    writeFileSync(join(repo.parent, "outside.md"), "OUTSIDE-CONTENT\n");
    mkdirSync(join(repo.root, ".ari", "designs"), { recursive: true });
    symlinkSync(join(repo.parent, "outside.md"), join(repo.root, DESIGN));

    const saved = await save(repo);

    expect(saved.artifacts).toEqual([]);
    expect(saved.warnings).toEqual([`${DESIGN} was not captured: it is a symbolic link or lies behind one`]);
    expect(JSON.stringify(storedEntry(repo, saved.id))).not.toContain("OUTSIDE-CONTENT");
  });

  test("escapes the control characters of a warning in the text, and keeps them in JSON", async () => {
    const hidden = `docs/{id}${ESC}[2K.md`;
    repo.write(
      ".ari/packs/write-up.yaml",
      [
        "name: write-up",
        "stages:",
        "  - name: write",
        "    instruction: Write {id}.",
        "    gates:",
        `      - { kind: artifact, path: "${hidden}", minBytes: 1 }`,
        "",
      ].join("\n"),
    );
    await repo.commitAll("pack");
    await startSdlc(repo, { pack: "write-up" });
    const artifact = hidden.replace("{id}", TASK);
    mkdirSync(join(repo.root, artifact), { recursive: true });
    const warning = `${artifact} was not captured: it is not a regular file`;

    const text = (await expectOk(repo, ["memory", "--snapshot"])).stdout;
    const saved = await save(repo);

    expect(text).toContain(`warning: docs/${TASK}${ESCAPES.esc}[2K.md was not captured`);
    expect(withoutRaw(text, [ESC]), text).toBe(true);
    expect(saved.warnings).toEqual([warning]);
  });

  test("keeps the newest entries of each task and records what it pruned in the entry that did it", async () => {
    repo.write(".ari/config.json", JSON.stringify({ snapshots: { keep: 2 } }));
    await repo.commitAll("keep two");
    await startSdlc(repo);
    const ids: string[] = [];
    for (const version of ["v1", "v2", "v3", "v4"]) {
      repo.write(DESIGN, designText(version));
      ids.push((await save(repo)).id);
    }

    expect(snapshotIds(repo)).toEqual(ids.slice(2));
    expect(storedEntry(repo, ids[2] ?? "").pruned).toEqual([ids[0] ?? ""]);
    expect(storedEntry(repo, ids[3] ?? "").pruned).toEqual([ids[1] ?? ""]);
  });

  test("lists entries oldest first, filters by task and reports entries it cannot read", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const first = await save(repo, ["--reason", "one"]);
    repo.write(DESIGN, designText("v2"));
    const second = await save(repo);
    repo.write(join(".git", "ari", "snapshots", "20200101T000000000Z.json"), "{ not json");

    const listing = await ariJson<Listing>(repo, ["memory", "--snapshots"]);
    const other = await ariJson<Listing>(repo, ["memory", "--snapshots", "--task", "elsewhere"]);
    const text = await ari(repo, ["memory", "--snapshots"]);

    expect(listing.entries.map((row) => row.id)).toEqual([first.id, second.id]);
    expect(listing.entries[0]).toMatchObject({ artifacts: [DESIGN], kind: "save", reason: "one", trigger: "manual" });
    expect(listing.unreadable).toHaveLength(1);
    expect(listing.unreadable[0]).toMatchObject({ id: "20200101T000000000Z" });
    expect(other.entries).toEqual([]);
    expect(text.stdout).toContain(`${first.id}  save manual  ${TASK}  design (active)  1 artifact  one`);
    expect(text.stdout).toContain("20200101T000000000Z  unreadable");
  });

  test("says that there are no snapshots yet", async () => {
    await startSdlc(repo);

    const text = await ari(repo, ["memory", "--snapshots"]);

    expect(text).toMatchObject({ exitCode: 0, stdout: "No snapshots yet. Run 'ari memory --snapshot' to save one\n" });
  });

  test("shows the plan summary and the saved context pack, and everything in JSON", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo, ["--reason", "Before the review"]);

    const text = await ari(repo, ["memory", "--snapshots", saved.id]);
    const json = await ariJson<View>(repo, ["memory", "--snapshots", saved.id]);

    expect(text.stdout).toContain(`Snapshot ${saved.id} (save, manual) of task "${TASK}"`);
    expect(text.stdout).toContain("Reason: Before the review");
    expect(text.stdout).toContain("Pack: sdlc; stage design (1); status active");
    expect(text.stdout).toContain(`${DESIGN}  ${sha256Hex(designText("v1"))}`);
    expect(text.stdout).toContain(json.entry.context.text);
    expect(json).toEqual({ entry: storedEntry(repo, saved.id), integrity: { ok: true, problems: [] } });
  });

  test("shows an entry whose text no longer matches its hash, with the problem named", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    const path = join(repo.root, ".git", "ari", "snapshots", `${saved.id}.json`);
    writeFileSync(path, repo.read(`.git/ari/snapshots/${saved.id}.json`).replace("v1", "v9"));

    const json = await ariJson<View>(repo, ["memory", "--snapshots", saved.id]);

    expect(json.integrity).toEqual({ ok: false, problems: [`${DESIGN} does not match its SHA-256`] });
  });

  test.each([
    [["memory", "--snapshot"], "No task is active in this worktree"],
    [["memory", "--snapshot", "--task", "ghost"], 'Task "ghost" does not exist'],
    [["memory", "--snapshots", "20200101T000000000Z"], 'The snapshot history has no entry "20200101T000000000Z"'],
  ])("%j fails with a hint and writes nothing", async (args, message) => {
    const output = await expectFailure(repo, args);

    expect(output).toContain(message);
    expect(snapshotIds(repo)).toEqual([]);
  });

  test("refuses a blank reason as a usage error", async () => {
    await startSdlc(repo);

    const result = await ari(repo, ["memory", "--snapshot", "--reason", "  "]);

    expect(result.exitCode).toBe(2);
    expect(snapshotIds(repo)).toEqual([]);
  });

  test("saves a task that is not the active one when --task names it", async () => {
    const id = await startSdlc(repo);
    await expectOk(repo, ["task", id, "--block", "Which option?"]);

    const saved = await save(repo, ["--task", id]);

    expect(saved).toMatchObject({ saved: true, status: "blocked", task: id });
  });
});
