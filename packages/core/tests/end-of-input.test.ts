import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { closeSync, openSync } from "node:fs";
import { devNull } from "node:os";
import { PassThrough } from "node:stream";
import { untilEndOfInput } from "../src/end-of-input";

const RAW_MODE_FAILURE = "setRawMode failed with errno: 5";

let descriptor: number;

beforeEach(() => {
  descriptor = openSync(devNull, "r");
});

afterEach(() => {
  closeSync(descriptor);
});

function answerAfter(input: PassThrough, error: Error): Promise<string> {
  return untilEndOfInput({ edits: false, input }, async () => {
    input.emit("error", error);
    return "answered";
  });
}

describe("a prompt on a terminal that is gone", () => {
  test("ignores what the input reports once its descriptor is no longer a terminal", async () => {
    const input = Object.assign(new PassThrough(), { fd: descriptor, isTTY: true });

    expect(await answerAfter(input, new Error(RAW_MODE_FAILURE))).toBe("answered");
    expect(() => input.emit("error", new Error(RAW_MODE_FAILURE))).toThrow(RAW_MODE_FAILURE);
  });

  test("leaves the errors of an input that is not a terminal alone", async () => {
    const input = new PassThrough();

    await expect(answerAfter(input, new Error(RAW_MODE_FAILURE))).rejects.toThrow(RAW_MODE_FAILURE);
  });
});
