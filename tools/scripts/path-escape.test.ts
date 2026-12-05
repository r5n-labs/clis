import { expect, test } from "bun:test";
import { sep } from "node:path";
import { isEscapingPath } from "./path-escape";

test.each([
  ["..", true],
  [`..${sep}sibling`, true],
  [`${sep}absolute`, true],
  [`nested${sep}file`, false],
  ["..hidden", false],
])("reports %p as escaping: %p", (path, escapes) => {
  expect(isEscapingPath(path)).toBe(escapes);
});
