import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { readTextIfPresent, readTextIfPresentSync } from "../../index";
import { tempDirectoryFactory } from "../../testing";

const tempDirectory = tempDirectoryFactory("core-read-text-");

test.each([
  ["async", readTextIfPresent],
  ["sync", async (path: string) => readTextIfPresentSync(path)],
])("the %s reader returns the text, null without a file and throws any other failure", async (_, read) => {
  const directory = tempDirectory();
  const path = join(directory, "record.txt");

  expect(await read(path)).toBeNull();
  writeFileSync(path, "zażółć\n");
  expect(await read(path)).toBe("zażółć\n");
  await expect(read(directory)).rejects.toThrow("EISDIR");
});
