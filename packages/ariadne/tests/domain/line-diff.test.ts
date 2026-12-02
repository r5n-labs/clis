import { describe, expect, test } from "bun:test";
import { diffLines } from "../../src/domain/line-diff";

describe("diffLines", () => {
  test("lists only the changed lines, removals before additions", () => {
    const before = ["---", 'status: "active"', "supersededBy: null", "---", "Keep this text.", ""].join("\n");
    const after = ["---", 'status: "archived"', 'supersededBy: "older"', "---", "Keep this text.", ""].join("\n");

    expect(diffLines(before, after)).toEqual([
      '-status: "active"',
      "-supersededBy: null",
      '+status: "archived"',
      '+supersededBy: "older"',
    ]);
  });

  test("shows a new text as additions and a removed text as removals", () => {
    expect(diffLines("", "one\ntwo\n")).toEqual(["+one", "+two"]);
    expect(diffLines("one\ntwo\n", "")).toEqual(["-one", "-two"]);
  });

  test("returns nothing for equal texts and keeps the lines that moved apart", () => {
    expect(diffLines("same\ntext\n", "same\ntext\n")).toEqual([]);
    expect(diffLines("a\nb\nc\n", "a\nx\nb\nc\ny\n")).toEqual(["+x", "+y"]);
  });
});
