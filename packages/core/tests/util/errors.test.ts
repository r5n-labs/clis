import { expect, test } from "bun:test";
import { errorCode, errorMessage, hasErrorCode } from "../../src/util/errors";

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
