import { expect, test } from "bun:test";
import { attempt, attemptAsync, errorCode, errorMessage, hasErrorCode } from "../../src/util/errors";

test("errorCode returns only a string code from an object", () => {
  expect(errorCode(Object.assign(new Error("missing"), { code: "ENOENT" }))).toBe("ENOENT");
  expect(errorCode({ code: "EEXIST" })).toBe("EEXIST");
  expect(errorCode(Object.assign(new Error("numeric"), { code: 2 }))).toBeUndefined();
  expect(errorCode(new Error("plain"))).toBeUndefined();
  expect(errorCode(null)).toBeUndefined();
  expect(errorCode("ENOENT")).toBeUndefined();
});

test("hasErrorCode compares the code and ignores values without one", () => {
  expect(hasErrorCode({ code: "ENOENT" }, "ENOENT")).toBe(true);
  expect(hasErrorCode({ code: "EEXIST" }, "ENOENT")).toBe(false);
  expect(hasErrorCode(undefined, "ENOENT")).toBe(false);
});

test("errorMessage reads an Error message and stringifies anything else", () => {
  expect(errorMessage(new Error("boom"))).toBe("boom");
  expect(errorMessage("text")).toBe("text");
  expect(errorMessage(42)).toBe("42");
});

test("attempt returns the result, or undefined when the function throws", () => {
  expect(attempt(() => 42)).toBe(42);
  expect(
    attempt(() => {
      throw new Error("boom");
    }),
  ).toBeUndefined();
});

test("attemptAsync returns the resolved value, or undefined when the promise rejects or the function throws", async () => {
  expect(await attemptAsync(async () => "ok")).toBe("ok");
  expect(await attemptAsync(() => Promise.reject(new Error("boom")))).toBeUndefined();
  expect(
    await attemptAsync(() => {
      throw new Error("sync");
    }),
  ).toBeUndefined();
});
