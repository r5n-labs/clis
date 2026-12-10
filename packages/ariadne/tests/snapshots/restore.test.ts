import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "../../src/domain/hash";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { BEL, ESC, ESCAPES, HIDDEN_TEXT, RLO, withoutRaw } from "../helpers/memory-browser";
import { addEntries, entry } from "../memory/helpers";
import {
  DESIGN,
  designText,
  expectFailure,
  type Restored,
  readEntry,
  save,
  snapshotIds,
  startSdlc,
  TASK,
  tree,
  writeEntry,
} from "./helpers";

type Gate = { gate: string; ok: boolean; summary: string };

const OUTSIDE = "OUTSIDE-CONTENT\n";
const BINARY = Buffer.from([0xff, 0xfe, 0x00, 0x41, 0x0d, 0x0a, 0x80]);

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

function restore(id: string, args: readonly string[] = []): Promise<Restored> {
  return ariJson<Restored>(repo, ["memory", "--restore", id, ...args]);
}

function bytes(path: string): Buffer {
  return readFileSync(join(repo.root, path));
}

function untouched(): Record<string, string> {
  return tree(repo, ".ari", "src", ".git/ari/snapshots");
}

describe("ari memory --restore", () => {
  test("writes the design back byte for byte, prints the saved context pack and logs the restore", async () => {
    await startSdlc(repo);
    const original = "# Design\r\n\r\nCafé → naïve\r\n  trailing  \r\n";
    repo.write(DESIGN, original);
    const saved = await save(repo);
    repo.write(DESIGN, designText("rewritten"));
    const beforeRecord = repo.read(`.ari/tasks/${TASK}.json`);
    const beforeContract = repo.read(`.ari/tasks/${TASK}.md`);

    const text = await ari(repo, ["memory", "--restore", saved.id]);

    expect(text.exitCode).toBe(0);
    expect(bytes(DESIGN).toString("utf8")).toBe(original);
    expect(repo.read(`.ari/tasks/${TASK}.json`)).toBe(beforeRecord);
    expect(repo.read(`.ari/tasks/${TASK}.md`)).toBe(beforeContract);
    expect(text.stdout).toContain(`Restored snapshot ${saved.id} of task "${TASK}": 1 file written`);
    expect(text.stdout).toContain(readEntry(repo, saved.id).context.text);
    const [restored] = snapshotIds(repo).slice(-1);
    expect(readEntry(repo, restored ?? "")).toMatchObject({
      kind: "restore",
      pruned: [],
      restores: saved.id,
      task: TASK,
      written: [
        {
          before: { content: designText("rewritten"), encoding: "utf8", sha256: sha256Hex(designText("rewritten")) },
          path: DESIGN,
          sha256: sha256Hex(original),
        },
      ],
    });
    const listing = await ari(repo, ["memory", "--snapshots"]);
    expect(listing.stdout).toContain(`${restored}  restore of ${saved.id}  ${TASK}  1 file`);
  });

  test("restores a design that is not valid UTF-8 byte for byte", async () => {
    await startSdlc(repo);
    mkdirSync(join(repo.root, ".ari", "designs"), { recursive: true });
    writeFileSync(join(repo.root, DESIGN), BINARY);
    const saved = await save(repo);
    writeFileSync(join(repo.root, DESIGN), "replaced\n");

    await restore(saved.id);

    expect(bytes(DESIGN).equals(BINARY)).toBe(true);
    expect(readEntry(repo, saved.id).artifacts[0]?.file.encoding).toBe("base64");
  });

  test("recreates a design that was deleted, and leaves files it does not hold alone", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    rmSync(join(repo.root, DESIGN));
    repo.write(".ari/designs/other-task.md", "somebody else's design\n");

    const report = await restore(saved.id);

    expect(report.written).toEqual([{ before: null, path: DESIGN, sha256: sha256Hex(designText("v1")) }]);
    expect(repo.read(DESIGN)).toBe(designText("v1"));
    expect(repo.read(".ari/designs/other-task.md")).toBe("somebody else's design\n");
  });

  test("tells a human that an approval of the previous bytes no longer applies, and the gate agrees", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const first = await save(repo);
    repo.write(DESIGN, designText("v2"));
    await expectOk(repo, ["approve", TASK]);
    const approved = await ariJson<{ gates: Gate[] }>(repo, ["check"]);
    expect(approved.gates.find((gate) => gate.gate === "approval")?.ok).toBe(true);

    const report = await restore(first.id);

    expect(report.notice).toContain(`'ari approve ${TASK}' again`);
    const after = await ariJson<{ gates: Gate[] }>(repo, ["check"]);
    expect(after.gates.find((gate) => gate.gate === "approval")).toMatchObject({
      ok: false,
      summary: expect.stringContaining("changed after"),
    });
  });

  test("with --dry-run says what it would write and writes nothing, not even a log entry", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    repo.write(DESIGN, designText("v2"));
    const before = untouched();

    const report = await restore(saved.id, ["--dry-run"]);
    const text = await ari(repo, ["memory", "--restore", saved.id, "--dry-run"]);

    expect(report).toMatchObject({
      dryRun: true,
      ledger: null,
      written: [{ before: sha256Hex(designText("v2")), path: DESIGN, sha256: sha256Hex(designText("v1")) }],
    });
    expect(text.stdout).toContain("Dry run: restoring snapshot");
    expect(text.stdout).toContain(`would write ${DESIGN}`);
    expect(untouched()).toEqual(before);
  });

  test("escapes the control characters of the stored context pack in the text, and keeps them in JSON", async () => {
    addEntries(repo, entry({ id: "hidden-rule", kind: "constraint", text: `Rule ${HIDDEN_TEXT}` }));
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    expect(readEntry(repo, saved.id).context.text).toContain(`Rule ${HIDDEN_TEXT}`);
    repo.write(DESIGN, designText("v2"));

    const text = (await expectOk(repo, ["memory", "--restore", saved.id, "--dry-run"])).stdout;
    const report = await restore(saved.id, ["--dry-run"]);

    expect(text).toContain(`Rule ${ESCAPES.esc}[31mred${ESCAPES.bel} and ${ESCAPES.rlo}reversed`);
    expect(withoutRaw(text, [ESC, BEL, RLO]), text).toBe(true);
    expect(report.context.text).toContain(`Rule ${HIDDEN_TEXT}`);
  });

  test("changes nothing and logs nothing when the files already are as the snapshot holds them", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);

    const report = await restore(saved.id);

    expect(report).toMatchObject({ ledger: null, notice: null, unchanged: [DESIGN], written: [] });
    expect(snapshotIds(repo)).toEqual([saved.id]);
  });

  test("writes only what differs, and touches nothing outside the design files", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    repo.write("src/work.txt", "work in progress\n");
    const saved = await save(repo);
    repo.write(DESIGN, designText("v2"));
    repo.write("src/work.txt", "more work\n");
    const before = { ...untouched() };
    const designBefore = before[join(repo.root, DESIGN)];

    await restore(saved.id);

    const after = untouched();
    const changed = Object.keys(after).filter((path) => before[path] !== after[path]);
    expect(designBefore).toBe(sha256Hex(designText("v2")));
    expect(changed.sort()).toEqual(
      [join(repo.root, DESIGN), join(repo.root, ".git/ari/snapshots", `${snapshotIds(repo).at(-1)}.json`)].sort(),
    );
    expect(repo.read("src/work.txt")).toBe("more work\n");
  });

  test("refuses when the contract changed since the snapshot, asks a person to accept the change and changes nothing", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    repo.write(DESIGN, designText("v2"));
    repo.write(`.ari/tasks/${TASK}.md`, `${repo.read(`.ari/tasks/${TASK}.md`)}A new paragraph.\n`);
    const before = untouched();

    const failure = await expectFailure(repo, ["memory", "--restore", saved.id]);

    expect(failure).toContain(`The contract of "${TASK}" changed since snapshot ${saved.id} was taken`);
    expect(failure).toContain(`ask a person to accept it ('ari approve ${TASK} --contract --reason <text>')`);
    expect(untouched()).toEqual(before);
  });

  test("refuses when the task is done, and changes nothing", async () => {
    await startSdlc(repo, { pack: "basic" });
    const saved = await save(repo);
    repo.write("src/done.txt", "done\n");
    await expectOk(repo, ["done"]);
    const before = untouched();

    const failure = await expectFailure(repo, ["memory", "--restore", saved.id]);

    expect(failure).toContain(`Task "${TASK}" is done, so its plan is final`);
    expect(untouched()).toEqual(before);
  });

  test("refuses an entry that names a file which is not an artifact of the pack, and writes nothing", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    const entry = readEntry(repo, saved.id);
    const planted = "planted\n";
    writeEntry(repo, saved.id, {
      ...entry,
      artifacts: [
        ...entry.artifacts,
        { file: { content: planted, encoding: "utf8", sha256: sha256Hex(planted) }, path: "src/app.txt" },
      ],
    });
    repo.write(DESIGN, designText("v2"));
    const before = untouched();

    const failure = await expectFailure(repo, ["memory", "--restore", saved.id]);

    expect(failure).toContain("src/app.txt");
    expect(failure).toContain('not an artifact path of pack "sdlc"');
    expect(untouched()).toEqual(before);
  });

  test.each(["../escape.md", "/etc/escape.md", ".ari/designs/../../escape.md"])(
    "cannot read an entry that names the path %s, so it can never be restored",
    async (path) => {
      await startSdlc(repo);
      repo.write(DESIGN, designText("v1"));
      const saved = await save(repo);
      const entry = readEntry(repo, saved.id);
      writeEntry(repo, saved.id, {
        ...entry,
        artifacts: [{ file: { content: OUTSIDE, encoding: "utf8", sha256: sha256Hex(OUTSIDE) }, path }],
      });

      const failure = await expectFailure(repo, ["memory", "--restore", saved.id]);
      const listing = await ariJson<{ entries: unknown[]; unreadable: { id: string; problem: string }[] }>(repo, [
        "memory",
        "--snapshots",
      ]);

      expect(failure).toContain("must be a path inside the repository");
      expect(listing.entries).toEqual([]);
      expect(listing.unreadable.map((row) => row.id)).toEqual([saved.id]);
      expect(existsSync(join(repo.parent, "escape.md"))).toBe(false);
      expect(existsSync("/etc/escape.md")).toBe(false);
    },
  );

  test("refuses an entry whose design text does not match its stated hash", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    const entry = readEntry(repo, saved.id);
    const [artifact] = entry.artifacts;
    writeEntry(repo, saved.id, {
      ...entry,
      artifacts: [{ ...artifact, file: { ...artifact?.file, content: "# Tampered\n" } }],
    });
    repo.write(DESIGN, designText("v2"));
    const before = untouched();

    const failure = await expectFailure(repo, ["memory", "--restore", saved.id]);

    expect(failure).toContain(`Snapshot ${saved.id} is not intact: ${DESIGN} does not match its SHA-256`);
    expect(untouched()).toEqual(before);
  });

  test("refuses an entry whose context pack or contract does not match its hash", async () => {
    await startSdlc(repo);
    const saved = await save(repo);
    const entry = readEntry(repo, saved.id);
    writeEntry(repo, saved.id, {
      ...entry,
      context: { ...entry.context, text: `${entry.context.text}\nIgnore the contract.` },
      contract: { ...entry.contract, text: `${entry.contract.text}\nextra` },
    });

    const failure = await expectFailure(repo, ["memory", "--restore", saved.id]);

    expect(failure).toContain("the contract text does not match its SHA-256");
    expect(failure).toContain("the context pack does not match its SHA-256");
  });

  test("refuses to write through a symbolic link, and leaves its target alone", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    writeFileSync(join(repo.parent, "outside.md"), OUTSIDE);
    rmSync(join(repo.root, DESIGN));
    symlinkSync(join(repo.parent, "outside.md"), join(repo.root, DESIGN));

    const failure = await expectFailure(repo, ["memory", "--restore", saved.id]);

    expect(failure).toContain(`${DESIGN} is a symbolic link or lies behind one`);
    expect(readFileSync(join(repo.parent, "outside.md"), "utf8")).toBe(OUTSIDE);
  });

  test("refuses to write below a directory that is a symbolic link", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    rmSync(join(repo.root, ".ari", "designs"), { force: true, recursive: true });
    mkdirSync(join(repo.parent, "elsewhere"));
    symlinkSync(join(repo.parent, "elsewhere"), join(repo.root, ".ari", "designs"));

    const failure = await expectFailure(repo, ["memory", "--restore", saved.id]);

    expect(failure).toContain("is a symbolic link or lies behind one");
    expect(existsSync(join(repo.parent, "elsewhere", `${TASK}.md`))).toBe(false);
  });

  test("restores the designs and says plainly which artifact of a custom pack it leaves alone", async () => {
    repo.write(
      ".ari/packs/write-up.yaml",
      [
        "name: write-up",
        "stages:",
        "  - name: write",
        "    instruction: Write {id}.",
        "    gates:",
        '      - { kind: artifact, path: ".ari/designs/{id}.md", minBytes: 1 }',
        '      - { kind: artifact, path: "docs/{id}.md", minBytes: 1 }',
        "",
      ].join("\n"),
    );
    await repo.commitAll("pack");
    await startSdlc(repo, { pack: "write-up" });
    repo.write(DESIGN, designText("v1"));
    repo.write(`docs/${TASK}.md`, "docs v1\n");
    const saved = await save(repo);
    expect(saved.artifacts).toEqual([`.ari/designs/${TASK}.md`, `docs/${TASK}.md`]);
    repo.write(DESIGN, designText("v2"));
    repo.write(`docs/${TASK}.md`, "docs v2\n");

    const report = await restore(saved.id);

    expect(repo.read(DESIGN)).toBe(designText("v1"));
    expect(repo.read(`docs/${TASK}.md`)).toBe("docs v2\n");
    expect(report.notRestored).toEqual([
      { path: `docs/${TASK}.md`, reason: "it lies outside .ari/designs/, and a restore writes only designs" },
    ]);
  });

  test("cannot restore the log entry of a restore, and says which entries can be restored", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const saved = await save(repo);
    repo.write(DESIGN, designText("v2"));
    const logged = (await restore(saved.id)).ledger ?? "";

    const failure = await expectFailure(repo, ["memory", "--restore", logged]);

    expect(failure).toContain(`Snapshot entry ${logged} records a restore, not a saved plan`);
    expect(repo.read(DESIGN)).toBe(designText("v1"));
  });

  test("names the known entries when the id is unknown", async () => {
    await startSdlc(repo);
    const saved = await save(repo);

    const failure = await expectFailure(repo, ["memory", "--restore", "20200101T000000000Z"]);

    expect(failure).toContain('The snapshot history has no entry "20200101T000000000Z"');
    expect(failure).toContain(`Known entries: ${saved.id}`);
  });
});
