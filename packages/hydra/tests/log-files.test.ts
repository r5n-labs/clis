import { beforeEach, describe, expect, test } from "bun:test";
import { mkdir, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { discoverLogFiles, formatFileSize, pickLogFile, tailLines } from "../src/providers/log-files";
import type { RunnerLogFile } from "../src/providers/types";

const makeLogFile = (overrides: Partial<RunnerLogFile>): RunnerLogFile => ({
  mtime: new Date("2026-01-01T00:00:00Z"),
  name: "Worker_20260101-000000-utc.log",
  path: "/tmp/Worker_20260101-000000-utc.log",
  size: 0,
  type: "worker",
  ...overrides,
});

describe("pickLogFile", () => {
  test("picks the newest file of the preferred type", () => {
    const files = [
      makeLogFile({ mtime: new Date("2026-03-01T00:00:00Z"), name: "runner-new", type: "runner" }),
      makeLogFile({ mtime: new Date("2026-02-01T00:00:00Z"), name: "worker-new", type: "worker" }),
      makeLogFile({ mtime: new Date("2026-01-01T00:00:00Z"), name: "worker-old", type: "worker" }),
    ];

    const picked = pickLogFile(files, "worker");

    expect(picked?.file.name).toBe("worker-new");
    expect(picked?.fallback).toBe(false);
  });

  test("falls back to the newest file when preferred type is missing", () => {
    const files = [
      makeLogFile({ mtime: new Date("2026-03-01T00:00:00Z"), name: "runner-new", type: "runner" }),
      makeLogFile({ mtime: new Date("2026-01-01T00:00:00Z"), name: "runner-old", type: "runner" }),
    ];

    const picked = pickLogFile(files, "worker");

    expect(picked?.file.name).toBe("runner-new");
    expect(picked?.fallback).toBe(true);
  });

  test("returns null when there are no files", () => {
    expect(pickLogFile([], "worker")).toBeNull();
  });
});

describe("tailLines", () => {
  test.each([
    ["returns the last N lines", "a\nb\nc\nd\n", 2, "c\nd"],
    ["returns everything when N exceeds line count", "a\nb\n", 10, "a\nb"],
    ["handles content without trailing newline", "a\nb\nc", 2, "b\nc"],
    ["returns empty string for empty content", "", 5, ""],
    ["returns empty string for a lone newline", "\n", 5, ""],
    ["returns empty string for a zero count", "a\nb", 0, ""],
    ["returns empty string for a negative count", "a\nb", -1, ""],
  ])("%s", (_case, content, count, expected) => {
    expect(tailLines(content, count)).toBe(expected);
  });
});

describe("formatFileSize", () => {
  test.each([
    ["bytes", 512, "512 B"],
    ["kilobytes", 2048, "2.0 KB"],
    ["megabytes", 5 * 1024 * 1024, "5.0 MB"],
  ])("formats %s", (_unit, size, expected) => {
    expect(formatFileSize(size)).toBe(expected);
  });
});

describe("discoverLogFiles", () => {
  let diagDir: string;

  const tempRoot = tempDirectoryFactory("hydra-logs-");

  beforeEach(async () => {
    diagDir = tempRoot();
    await mkdir(diagDir, { recursive: true });
  });

  const writeLog = async (name: string, mtime: Date, content = "log") => {
    const path = join(diagDir, name);
    await writeFile(path, content);
    await utimes(path, mtime, mtime);
  };

  test("returns empty array for missing directory", async () => {
    expect(await discoverLogFiles(join(diagDir, "does-not-exist"))).toEqual([]);
  });

  test("returns empty array for empty directory", async () => {
    expect(await discoverLogFiles(diagDir)).toEqual([]);
  });

  test("discovers and classifies log files sorted newest-first", async () => {
    await writeLog("Worker_20260101-000000-utc.log", new Date("2026-01-01T00:00:00Z"));
    await writeLog("Worker_20260301-000000-utc.log", new Date("2026-03-01T00:00:00Z"));
    await writeLog("Runner_20260201-000000-utc.log", new Date("2026-02-01T00:00:00Z"));

    const files = await discoverLogFiles(diagDir);

    expect(files.map((f) => f.name)).toEqual([
      "Worker_20260301-000000-utc.log",
      "Runner_20260201-000000-utc.log",
      "Worker_20260101-000000-utc.log",
    ]);
    expect(files.map((f) => f.type)).toEqual(["worker", "runner", "worker"]);
  });

  test("ignores unrelated files and directories", async () => {
    await writeLog("Worker_20260101-000000-utc.log", new Date("2026-01-01T00:00:00Z"));
    await writeFile(join(diagDir, "notes.txt"), "not a log");
    await writeFile(join(diagDir, "Worker_.log"), "not a log");
    await writeFile(join(diagDir, "Worker_20260115.log.bak"), "not a log");
    await writeFile(join(diagDir, ".DS_Store"), "not a log");
    await mkdir(join(diagDir, "Worker_20260102-000000-utc.log"), { recursive: true });

    const files = await discoverLogFiles(diagDir);

    expect(files.map((f) => f.name)).toEqual(["Worker_20260101-000000-utc.log"]);
  });

  test("records file size and mtime", async () => {
    const mtime = new Date("2026-02-01T00:00:00Z");
    await writeLog("Runner_20260201-000000-utc.log", mtime, "12345");

    const files = await discoverLogFiles(diagDir);

    expect(files).toHaveLength(1);
    expect(files[0]?.size).toBe(5);
    expect(files[0]?.mtime.getTime()).toBe(mtime.getTime());
  });
});
