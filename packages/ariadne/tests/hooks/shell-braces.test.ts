import { expect, test } from "bun:test";
import { braceWords } from "../../src/services/hooks/shell-braces";

const HUGE = "9".repeat(20);

test("a sequence counts up and down, by its step, and from letter to letter", () => {
  expect(braceWords("x{1..3}")).toEqual(["x1", "x2", "x3"]);
  expect(braceWords("{3..-3..2}")).toEqual(["3", "1", "-1", "-3"]);
  expect(braceWords("{a..e..2}")).toEqual(["a", "c", "e"]);
  expect(braceWords("{1..2}{7..7}")).toEqual(["17", "27"]);
  expect(braceWords(`{1..3..${"9".repeat(400)}}`)).toEqual(["1"]);
});

test.each([`{${HUGE}..${HUGE}}`, `{-${HUGE}..-${HUGE}}`, `{${2 ** 53}..${2 ** 53 + 2}}`])(
  "a sequence of numbers too large to count, %s, ends and stays as written while the other braces are read",
  (sequence) => {
    expect(braceWords(sequence)).toEqual([sequence]);
    expect(braceWords(`{a,b}/${sequence}`)).toEqual([`a/${sequence}`, `b/${sequence}`]);
  },
);
