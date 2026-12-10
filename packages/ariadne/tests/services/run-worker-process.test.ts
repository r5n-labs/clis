import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readWorkerResult } from "../../src/services/run-worker-process";

const REPORT = {
  agent: "queue",
  outcome: "waiting",
  reason: "Stage design waits for a person",
  settles: [],
  task: "t-one",
  turns: [],
  waitsFor: "approval",
};
const ERROR = { _tag: "ConfigNotTrusted", causes: [], exitCode: 1, hint: "Run 'ari approve --config'", message: "No" };

let directory = "";

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "ari-worker-result-"));
});

afterEach(() => {
  rmSync(directory, { force: true, recursive: true });
});

function resultOf(document: unknown): ReturnType<typeof readWorkerResult> {
  const path = join(directory, "t-one.json");
  writeFileSync(path, `${JSON.stringify(document)}\n`);
  return readWorkerResult(path);
}

describe("readWorkerResult", () => {
  test("reads a run report and an error document that carry keys a newer ari added", () => {
    expect(resultOf({ ...REPORT, future: { lines: 2 } })).toEqual({
      kind: "report",
      report: { outcome: "waiting", reason: "Stage design waits for a person", waitsFor: "approval" },
    });

    const failed = resultOf({ error: { ...ERROR, future: true }, future: 1 });
    expect(failed.kind).toBe("error");
    if (failed.kind !== "error") return;
    expect(failed.error.message).toBe("No");
    expect(failed.error.hint).toBe("Run 'ari approve --config'");
    expect(failed.error._tag).toBe("ConfigNotTrusted");
  });

  test.each([
    ["no outcome", { ...REPORT, outcome: undefined }],
    ["an unknown outcome", { ...REPORT, outcome: "finished" }],
    ["no waitsFor", { ...REPORT, waitsFor: undefined }],
    ["an error without a message", { error: { ...ERROR, message: undefined } }],
    ["a list", [REPORT]],
  ])("treats a document with %s as no result", (_name, document) => {
    expect(resultOf(document)).toEqual({ kind: "none" });
  });
});
