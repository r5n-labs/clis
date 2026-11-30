import { expect, test } from "bun:test";
import { closeSync, ftruncateSync, openSync, readFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../../src/config/loader";
import { writeJson } from "../../src/storage/EvaluationStore";
import { checksum } from "../../src/storage/fingerprints";
import { ReviewSnapshotStore } from "../../src/verification/ReviewSnapshotStore";
import { cli, fixture } from "../helpers";

const SNIFF_BYTES = 8 * 1024;
const LARGE_TEXT_LINES = 200_000;
const SPARSE_BYTES = 256 * 1024 * 1024;
const UNRESOLVED_TEST =
  'func test_value():\n    var receiver = Counter.new()\n    receiver = mystery()\n    receiver.value()\n    dynamic.call("value")\n';

test("the snapshot manifest treats a file as binary only when its first 8 KiB contain a NUL byte", () => {
  const f = fixture();
  const late = `${"a".repeat(SNIFF_BYTES)}\0tail`;
  const edge = `${"b".repeat(SNIFF_BYTES - 1)}\0`;
  const exact = "c".repeat(SNIFF_BYTES);
  const large = "line of text\n".repeat(LARGE_TEXT_LINES);
  f.write("late-nul.txt", late);
  f.write("edge.bin", edge);
  f.write("exact.txt", exact);
  f.write("large.txt", large);
  f.write("binary.dat", "PK\0rest");
  const files = new ReviewSnapshotStore(f.loaded).captureFiles();
  expect(files["binary.dat"]).toBeUndefined();
  expect(files["edge.bin"]).toBeUndefined();
  expect(files["late-nul.txt"]).toBe(checksum(late));
  expect(files["exact.txt"]).toBe(checksum(exact));
  expect(files["large.txt"]).toBe(checksum(large));
});

test("a large sparse binary file is classified from its first bytes", () => {
  const f = fixture();
  f.write("text.txt", "kept");
  const descriptor = openSync(join(f.loaded.root, "image.raw"), "w");
  try {
    writeSync(descriptor, Buffer.alloc(1));
    ftruncateSync(descriptor, SPARSE_BYTES);
  } finally {
    closeSync(descriptor);
  }
  expect(Object.keys(new ReviewSnapshotStore(f.loaded).captureFiles())).toEqual(["text.txt"]);
});

function unresolvedFixture() {
  const f = fixture("all");
  f.loaded.config.questions.changes = [];
  f.write("test.gd", UNRESOLVED_TEST);
  f.write("counter.gd", "class_name Counter\nfunc value():\n    return 1\n");
  writeJson(f.loaded.path, f.loaded.config);
  return f;
}

test("JSON indexes count unresolved expressions without quoting their source", async () => {
  const f = unresolvedFixture();
  const result = await cli(f.loaded.root, ["check", "--config", f.loaded.path, "--json"]);
  expect(result.code).toBe(0);
  expect(result.stdout).not.toContain("dynamic.call");
  expect(result.stdout).not.toContain("receiver.value()");
  const results: { contextReview: Record<string, unknown> }[] = JSON.parse(result.stdout).results;
  expect(results.some((item) => Number(item.contextReview.unresolvedCount) > 0)).toBe(true);
  for (const item of results) {
    expect(item.contextReview.unresolved).toBeUndefined();
    expect(item.contextReview.notes).toBeArray();
  }
});

test("snapshots are single-line JSON that store unresolved expressions once and restore them on load", async () => {
  const f = unresolvedFixture();
  const created = await cli(f.loaded.root, ["report", "create", "--config", f.loaded.path, "--json"]);
  expect(created.code).toBe(0);
  const { snapshotId, snapshotPath } = JSON.parse(created.stdout);
  const text = readFileSync(snapshotPath, "utf8");
  expect(text.trimEnd()).not.toContain("\n");
  const saved = JSON.parse(text).report;
  const holders = Object.values(saved.contexts as Record<string, { unresolved?: unknown }>).filter((context) =>
    JSON.stringify(context.unresolved ?? []).includes("dynamic.call()"),
  );
  expect(holders.length).toBeGreaterThan(0);
  expect(text.split("dynamic.call()").length - 1).toBe(holders.length);
  for (const item of saved.results) {
    expect(item.contextReview.unresolved).toBeUndefined();
    expect(item.contextReview.notes).toBeUndefined();
  }
  const restored = new ReviewSnapshotStore(loadConfig(f.loaded.path)).read(snapshotId);
  const expressions = restored.results.flatMap((item) =>
    item.contextReview.unresolved.flatMap((entry) => entry.expressions),
  );
  expect(expressions.some((expression) => expression.includes("dynamic.call()"))).toBe(true);
  expect(restored.results.every((item) => Array.isArray(item.contextReview.notes))).toBe(true);
  const holder = restored.results.find((item) =>
    item.contextReview.unresolved.some((entry) => entry.expressions.includes("dynamic.call()")),
  );
  if (!holder) throw new Error("Missing unresolved check");
  const shown = await cli(f.loaded.root, [
    "report",
    "show",
    holder.reviewId,
    "--snapshot",
    snapshotId,
    "--config",
    f.loaded.path,
  ]);
  expect(shown.code).toBe(0);
  expect(shown.stdout).toContain("dynamic.call()");
});
