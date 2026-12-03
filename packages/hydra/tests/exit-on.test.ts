import { expect, test } from "bun:test";
import { Exit } from "@r5n/cli-core";
import { exitOn, exitOnAsync } from "../src/exit-on";

class Known extends Error {
  constructor(readonly reason: string) {
    super(`known ${reason}`);
  }
}

const other = new RangeError("other");

function raise(error: Error): never {
  throw error;
}

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

test("a matching error becomes an Exit with its message and the hint, which a function derives from the error", async () => {
  const fixed = thrownBy(() => exitOn(Known, "fix it", () => raise(new Known("a"))));
  const derived = thrownBy(() =>
    exitOn(
      Known,
      (error) => `see ${error.reason}`,
      () => raise(new Known("b")),
    ),
  );

  expect(exitOn(Known, "fix it", () => 7)).toBe(7);
  expect(fixed).toBeInstanceOf(Exit);
  expect(fixed).toMatchObject({ hint: "fix it", message: "known a" });
  expect(derived).toMatchObject({ hint: "see b", message: "known b" });
  expect(await exitOnAsync(Known, "fix it", async () => 8)).toBe(8);
  await expect(exitOnAsync(Known, undefined, async () => raise(new Known("c")))).rejects.toMatchObject({
    hint: undefined,
    message: "known c",
  });
});

test("an error of another type passes through untouched, and Error matches every error", async () => {
  expect(thrownBy(() => exitOn(Known, "fix it", () => raise(other)))).toBe(other);
  await expect(exitOnAsync(Known, "fix it", async () => raise(other))).rejects.toBe(other);
  expect(thrownBy(() => exitOn(Error, "fix it", () => raise(other)))).toBeInstanceOf(Exit);
});
