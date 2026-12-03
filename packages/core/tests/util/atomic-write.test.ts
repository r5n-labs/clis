import { expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { errorCode, writeFileAtomically } from "../../index";
import { tempDirectoryFactory } from "../../testing";

const PERMISSION_BITS = 0o777;
const SHARED_MODE = 0o644;
const PRIVATE_MODE = 0o600;
const CLOSED_UMASK = 0o277;
const OPEN_UMASK = 0o022;
const MAX_FILE_NAME_LENGTH = 255;
const tempDirectory = tempDirectoryFactory("core-atomic-write-");

function withUmask<T>(mask: number, run: () => T): T {
  const previous = process.umask(mask);
  try {
    return run();
  } finally {
    process.umask(previous);
  }
}

function permissions(path: string): number {
  return statSync(path).mode & PERMISSION_BITS;
}

test("replaces the content of an existing file and leaves nothing else in the directory", () => {
  const directory = tempDirectory();
  const path = join(directory, "record.json");
  writeFileSync(path, "old");

  writeFileAtomically(path, "new");

  expect(readFileSync(path, "utf8")).toBe("new");
  expect(readdirSync(directory)).toEqual(["record.json"]);
});

test("creates a file that does not exist yet", () => {
  const path = join(tempDirectory(), "record.json");

  writeFileAtomically(path, "created");

  expect(readFileSync(path, "utf8")).toBe("created");
});

test("writes a file whose name is at the file-name limit", () => {
  const directory = tempDirectory();
  const name = "a".repeat(MAX_FILE_NAME_LENGTH);

  writeFileAtomically(join(directory, name), "long");

  expect(readdirSync(directory)).toEqual([name]);
});

test("writes bytes without converting them to text", () => {
  const path = join(tempDirectory(), "snapshot.bin");
  const bytes = Uint8Array.from([0xff, 0x00, 0xc3, 0x28, 0x7f]);

  writeFileAtomically(path, bytes);

  expect(new Uint8Array(readFileSync(path))).toEqual(bytes);
});

test("gives the file the requested mode even when the umask would narrow it", () => {
  const path = join(tempDirectory(), "shared.json");

  withUmask(CLOSED_UMASK, () => writeFileAtomically(path, "{}", { mode: SHARED_MODE }));

  expect(permissions(path)).toBe(SHARED_MODE);
});

test("applies the requested mode when it replaces a file with a different one", () => {
  const path = join(tempDirectory(), "private.json");
  writeFileSync(path, "old", { mode: SHARED_MODE });

  writeFileAtomically(path, "new", { mode: PRIVATE_MODE });

  expect(permissions(path)).toBe(PRIVATE_MODE);
});

test("leaves the mode to the umask when none is requested", () => {
  const path = join(tempDirectory(), "default.json");

  withUmask(OPEN_UMASK, () => writeFileAtomically(path, "{}"));

  expect(permissions(path)).toBe(SHARED_MODE);
});

test("keeps the existing file unchanged and leaves no temporary file when the write fails", () => {
  const directory = tempDirectory();
  const path = join(directory, "record.json");
  writeFileSync(path, "kept");

  expect(() => writeFileAtomically(path, 42 as unknown as string)).toThrow();

  expect(readFileSync(path, "utf8")).toBe("kept");
  expect(readdirSync(directory)).toEqual(["record.json"]);
});

test("rethrows the original error and leaves no temporary file when publishing fails", () => {
  const directory = tempDirectory();
  const target = join(directory, "occupied");
  mkdirSync(target);
  writeFileSync(join(target, "child"), "kept");

  let failure: unknown;
  try {
    writeFileAtomically(target, "new");
  } catch (error) {
    failure = error;
  }

  expect(errorCode(failure)).toBe("EISDIR");
  expect(readFileSync(join(target, "child"), "utf8")).toBe("kept");
  expect(readdirSync(directory)).toEqual(["occupied"]);
});

test("a durable write publishes the content and replaces an existing file", () => {
  const directory = tempDirectory();
  const path = join(directory, "leases.json");

  writeFileAtomically(path, "first", { durable: true, mode: PRIVATE_MODE });
  writeFileAtomically(path, "second", { durable: true, mode: PRIVATE_MODE });

  expect(readFileSync(path, "utf8")).toBe("second");
  expect(permissions(path)).toBe(PRIVATE_MODE);
  expect(readdirSync(directory)).toEqual(["leases.json"]);
});

test("streams content through a writer and publishes it only when the writer returns", () => {
  const directory = tempDirectory();
  const path = join(directory, "report.json");
  writeFileSync(path, "old");
  let visibleWhileWriting = "";

  writeFileAtomically(path, (descriptor) => {
    writeSync(descriptor, "first,");
    visibleWhileWriting = readFileSync(path, "utf8");
    writeSync(descriptor, "second");
  });

  expect(visibleWhileWriting).toBe("old");
  expect(readFileSync(path, "utf8")).toBe("first,second");
  expect(readdirSync(directory)).toEqual(["report.json"]);
});

test("keeps the existing file unchanged and leaves no temporary file when the writer throws", () => {
  const directory = tempDirectory();
  const path = join(directory, "report.json");
  writeFileSync(path, "kept");

  expect(() =>
    writeFileAtomically(path, (descriptor) => {
      writeSync(descriptor, "partial");
      throw new Error("encoder failed");
    }),
  ).toThrow("encoder failed");

  expect(readFileSync(path, "utf8")).toBe("kept");
  expect(readdirSync(directory)).toEqual(["report.json"]);
});
