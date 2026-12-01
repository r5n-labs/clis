import { expect, spyOn, test } from "bun:test";
import { Hash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReviewContext } from "../../src/domain/review-plan";
import type { SourceTarget } from "../../src/domain/source-target";
import { writeJson } from "../../src/storage/EvaluationStore";
import { contextFingerprint, contextIdentity, fingerprint } from "../../src/storage/fingerprints";

const ROOT = "/work/project";
const FLUSH_LENGTH = 65_536;
const LARGE_PARTS = 40;
const PART_LENGTH = 10_000;
const JSON_PUNCTUATION = 16;
const FILE_PARTS = 40;
const FILE_PART_LENGTH = 100_000;
const UNWRITTEN_LIMIT = 1_200_000;

const SOURCE_TARGET: SourceTarget = {
  id: "methods:src/a.ts:a",
  group: "methods",
  path: "src/a.ts",
  owner: "src/a.ts",
  name: "a",
  line: 1,
  endLine: 1,
  source: "a",
  comments: "",
  declarations: [],
  references: [],
  calls: [],
};

test("fingerprints keep the digests that name persisted cache entries", () => {
  const mixed = {
    z: [1, -2.5, true, null, "žółć 🦊", 'quote " backslash \\ tab\t control\u0001'],
    a: { nested: { b: 1, a: "x" }, empty: {}, list: [] },
    text: "line\nline",
  };
  expect(fingerprint(mixed)).toBe("69ba39e926096d3072464590bf9f3189b77231de677576be553b66a79fbb903d");
  expect(
    fingerprint({
      first: "a".repeat(FLUSH_LENGTH - 1),
      second: "🦊".repeat(10),
      third: ["é".repeat(40_000), "ż".repeat(40_000), { k: "🦊".repeat(3) }],
    }),
  ).toBe("44973726aa099d7cf83b3dddd6ea54649aebad4edd36ba3bcf106d731514541b");
  expect(() => fingerprint({ value: undefined })).toThrow("undefined");
});

test("a context identity yields the same input hash and context ID as separate fingerprints", () => {
  const context: ReviewContext = {
    language: "TypeScript",
    path: "src/a.ts",
    source: `${"x".repeat(70_000)} ż 🦊`,
    related: [{ path: "src/b.ts", source: "y".repeat(70_000) }],
    notes: ["note"],
  };
  const identity = contextIdentity(ROOT, SOURCE_TARGET, context);
  expect(identity.contextId).toBe("e423193b7480ecbca25a445a3a84138ede890680b064b3b85f564be1bb80bc1b");
  expect(identity.inputHash).toBe("ad0e941247c53ada4d6a02ba1765007b2be47930cf861b991c894b9d156c6e94");
  expect(contextFingerprint({ ...context })).toBe(identity.contextId);
});

test("identifying a context serialises it once", () => {
  let reads = 0;
  const context = Object.defineProperty(
    { language: "TypeScript", path: "src/a.ts", related: [] as ReviewContext["related"], source: "" },
    "source",
    {
      enumerable: true,
      get: () => {
        reads++;
        return "source";
      },
    },
  );
  const { contextId } = contextIdentity(ROOT, SOURCE_TARGET, context);
  expect(contextFingerprint(context)).toBe(contextId);
  expect(reads).toBe(1);
});

test("fingerprints hash large values in bounded chunks", () => {
  const update = spyOn(Hash.prototype, "update");
  try {
    fingerprint({ parts: Array.from({ length: LARGE_PARTS }, () => "x".repeat(PART_LENGTH)) });
    const chunks = update.mock.calls.map(([chunk]) => String(chunk).length);
    expect(chunks.reduce((total, length) => total + length, 0)).toBeGreaterThan(LARGE_PARTS * PART_LENGTH);
    expect(Math.max(...chunks)).toBeLessThanOrEqual(FLUSH_LENGTH + PART_LENGTH + JSON_PUNCTUATION);
  } finally {
    update.mockRestore();
  }
});

test("compact JSON files match JSON.stringify for nested, sparse and multi-byte values", () => {
  const directory = mkdtempSync(join(tmpdir(), "argus-encoding-"));
  try {
    const values: unknown[] = [
      {},
      [],
      { a: undefined, b: () => 1, c: 1, d: { e: undefined, f: [undefined, null, () => 2, "x"] } },
      { deep: { deeper: { deepest: { bottom: [1, { x: "y" }] } } }, é: "ż🦊" },
      { results: Array.from({ length: 3 }, (_, index) => ({ index, text: "é".repeat(FLUSH_LENGTH) })) },
      { when: new Date(0), list: [new Date(1)] },
    ];
    for (const [index, value] of values.entries()) {
      const path = join(directory, `${index}.json`);
      writeJson(path, value, "compact");
      expect(readFileSync(path, "utf8")).toBe(`${JSON.stringify(value)}\n`);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("compact JSON reaches the file in chunks while later values are still being encoded", () => {
  const directory = mkdtempSync(join(tmpdir(), "argus-encoding-"));
  try {
    let written = 0;
    const last = {
      toJSON: () => {
        written = readdirSync(directory).reduce((total, name) => total + statSync(join(directory, name)).size, 0);
        return "end";
      },
    };
    const parts = Array.from({ length: FILE_PARTS }, () => ({ text: "x".repeat(FILE_PART_LENGTH) }));
    writeJson(join(directory, "report.json"), { results: [...parts, last] }, "compact");
    expect(readFileSync(join(directory, "report.json"), "utf8")).toEndWith(',"end"]}\n');
    expect(FILE_PARTS * FILE_PART_LENGTH - written).toBeLessThanOrEqual(UNWRITTEN_LIMIT);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
