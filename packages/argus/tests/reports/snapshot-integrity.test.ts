import { heapStats } from "bun:jsc";
import { expect, spyOn, test } from "bun:test";
import { Hash } from "node:crypto";
import { chmodSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { reportData } from "../../src/reports/report-data";
import { restoreEvidence, SharedEvidence } from "../../src/reports/SharedEvidence";
import { checksum } from "../../src/storage/fingerprints";
import { ReviewSnapshotStore } from "../../src/verification/ReviewSnapshotStore";
import { VerificationStore } from "../../src/verification/VerificationStore";
import { fixture } from "../helpers";

const ORIGINAL_BYTES = Buffer.from([0x63, 0x61, 0x66, 0xe9]);
const CHANGED_BYTES = Buffer.from([0x63, 0x61, 0x66, 0xf1]);
const NUL_BYTES = Buffer.from([0x61, 0x00, 0x62]);
const UNREADABLE_MODE = 0o000;
const LARGE_SOURCES = 50;
const LARGE_SOURCE_BYTES = 200_000;

async function snapshotFixture() {
  const f = fixture();
  f.loaded.root = realpathSync(f.loaded.root);
  f.loaded.config.root = f.loaded.root;
  f.write("example.gd", "func value():\n    return 1\n");
  const evidencePath = join(f.loaded.root, "guide.txt");
  writeFileSync(evidencePath, ORIGINAL_BYTES);
  const report = reportData(await f.plan(), 0);
  const snapshots = new ReviewSnapshotStore(f.loaded);
  snapshots.save(report, snapshots.captureFiles());
  const item = report.results[0];
  if (!item) throw new Error("Missing review");
  const submission = {
    version: 2,
    snapshotId: report.snapshotId,
    reviewer: { model: "fixture", promptVersion: "v1" },
    verdicts: [
      { reviewId: item.reviewId, verdict: "confirmed", rationale: "Inspected guide", evidence: ["guide.txt"] },
    ],
  };
  const store = new VerificationStore(f.loaded.root, join(f.loaded.stateDir, "verifications"));
  return { ...f, evidencePath, item, report, snapshots, store, submission };
}

test("snapshot submissions reject changed supplementary bytes with identical decoded text", async () => {
  const f = await snapshotFixture();
  expect(ORIGINAL_BYTES.toString()).toBe(CHANGED_BYTES.toString());
  writeFileSync(f.evidencePath, CHANGED_BYTES);
  expect(() => f.store.import(f.snapshots.resolve(f.submission), f.report)).toThrow("evidence changed");
});

test("saved verdicts accept unchanged non-UTF-8 evidence and expire when its bytes change", async () => {
  const f = await snapshotFixture();
  expect(f.store.import(f.snapshots.resolve(f.submission), f.report)).toBe(1);
  f.store.apply(f.report);
  expect(f.item.verification?.verdict).toBe("confirmed");
  writeFileSync(f.evidencePath, CHANGED_BYTES);
  f.store.apply(f.report);
  expect(f.item.verification).toBeNull();
});

test("snapshot byte hashes preserve UTF-8 digests and exclude NUL-containing files", async () => {
  const f = await snapshotFixture();
  const text = "café";
  f.write("utf8.txt", text);
  writeFileSync(join(f.loaded.root, "binary.dat"), NUL_BYTES);
  const files = f.snapshots.captureFiles();
  expect(files["utf8.txt"]).toBe(checksum(text));
  expect(files["guide.txt"]).not.toBe(checksum(ORIGINAL_BYTES.toString()));
  expect(Object.hasOwn(files, "binary.dat")).toBe(false);
  const legacy = f.snapshots.resolve(f.submission);
  const evidence = legacy.verdicts[0]?.evidence[0];
  if (!evidence) throw new Error("Missing evidence");
  evidence.sha256 = checksum(ORIGINAL_BYTES.toString());
  expect(() => f.store.import(legacy, f.report)).toThrow("evidence changed");
});

test("version-1 evidence must be readable project text that is not itself a symlink, whatever the manifest excludes", async () => {
  const f = await snapshotFixture();
  const verdict = (path: string, content: string | Buffer) => ({
    version: 1,
    reviewer: { model: "fixture", promptVersion: "v1" },
    verdicts: [
      {
        reviewId: f.item.reviewId,
        verdict: "confirmed",
        rationale: "Inspected the file",
        evidence: [{ path, sha256: checksum(content) }],
      },
    ],
  });
  f.write("plain.txt", "plain evidence");
  f.write("binary.dat", `data${"\0"}more`);
  f.write("unreadable.txt", "unreadable evidence");
  f.write("node_modules/library/guide.txt", "excluded evidence");
  f.write(".git/config", "git evidence");
  f.write("shared/guide.txt", "shared evidence");
  writeFileSync(join(f.directory, "outside.txt"), "outside evidence");
  symlinkSync("plain.txt", join(f.loaded.root, "link.txt"));
  symlinkSync("shared", join(f.loaded.root, "linked"));
  chmodSync(join(f.loaded.root, "unreadable.txt"), UNREADABLE_MODE);
  const files = f.snapshots.captureFiles();
  for (const path of ["unreadable.txt", "node_modules/library/guide.txt", ".git/config", "linked/guide.txt"])
    expect(Object.hasOwn(files, path)).toBe(false);
  expect(f.store.import(verdict("plain.txt", "plain evidence"), f.report)).toBe(1);
  expect(f.store.import(verdict("node_modules/library/guide.txt", "excluded evidence"), f.report)).toBe(1);
  expect(f.store.import(verdict(".git/config", "git evidence"), f.report)).toBe(1);
  expect(f.store.import(verdict("linked/guide.txt", "shared evidence"), f.report)).toBe(1);
  expect(() => f.store.import(verdict("../outside.txt", "outside evidence"), f.report)).toThrow("evidence changed");
  expect(() => f.store.import(verdict("binary.dat", `data${"\0"}more`), f.report)).toThrow("evidence changed");
  expect(() => f.store.import(verdict("link.txt", "plain evidence"), f.report)).toThrow("evidence changed");
  expect(() => f.store.import(verdict("unreadable.txt", "unreadable evidence"), f.report)).toThrow("cannot be read");
});

test("evidence shared by several contexts is verified once, and still has to match each context's path", () => {
  const related = [{ path: "shared.ts", source: "export const shared = 1;" }];
  const contexts = Object.fromEntries(
    ["a.ts", "b.ts", "c.ts"].map((path) => [path, { language: "TypeScript", path, source: path, related }]),
  );
  const shared = new SharedEvidence(contexts);
  const sharedId = shared.contexts["a.ts"]?.related[0]?.evidenceId ?? "";
  let reads = 0;
  const evidence = Object.defineProperty({ ...shared.fragments }, sharedId, {
    enumerable: true,
    get: () => {
      reads++;
      return shared.fragments[sharedId];
    },
  });
  expect(restoreEvidence({ contexts: shared.contexts }, evidence).contexts).toEqual(contexts);
  expect(reads).toBe(1);
  const misplaced = { path: "other.ts", sourceId: sharedId, related: [] };
  expect(() => restoreEvidence({ contexts: { ...shared.contexts, misplaced } }, evidence)).toThrow(
    "Invalid snapshot evidence",
  );
});

test("evidence shared by several contexts is fingerprinted once when a snapshot is saved", () => {
  const related = [{ path: "shared.ts", source: "export const shared = 1;" }];
  const paths = ["a.ts", "b.ts", "c.ts"];
  const contexts = Object.fromEntries(
    paths.map((path) => [path, { language: "TypeScript", path, source: path, related }]),
  );
  const digest = spyOn(Hash.prototype, "digest");
  try {
    const { fragments } = new SharedEvidence(contexts);
    expect(Object.keys(fragments)).toHaveLength(paths.length + related.length);
    expect(digest).toHaveBeenCalledTimes(paths.length + related.length);
  } finally {
    digest.mockRestore();
  }
});

test("a report owns its contexts without copying their source text", async () => {
  const f = fixture();
  f.write("example.gd", "func value():\n    return 1\n");
  const plan = await f.plan();
  const [item] = plan.items;
  if (!item) throw new Error("Missing review");
  const related = Array.from({ length: LARGE_SOURCES }, (_, index) => ({
    path: `${index}.gd`,
    source: String(index).padEnd(LARGE_SOURCE_BYTES, "x"),
  }));
  const context = { ...item.context, related, notes: ["note"], unresolved: [{ path: "a.gd", expressions: ["call"] }] };
  const large = { ...plan, items: [{ ...item, context }] };
  reportData(large, 0);
  Bun.gc(true);
  const before = heapStats().heapSize;
  const report = reportData(large, 0);
  Bun.gc(true);
  expect(heapStats().heapSize - before).toBeLessThan((LARGE_SOURCES * LARGE_SOURCE_BYTES) / 2);
  const [saved] = Object.values(report.contexts);
  expect(saved).toEqual(context);
  saved?.related.pop();
  saved?.notes?.pop();
  saved?.unresolved?.[0]?.expressions.pop();
  expect(context.related).toHaveLength(LARGE_SOURCES);
  expect(context.notes).toEqual(["note"]);
  expect(context.unresolved).toEqual([{ path: "a.gd", expressions: ["call"] }]);
});
