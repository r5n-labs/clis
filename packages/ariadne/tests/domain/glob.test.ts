import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../../src/domain/config";
import { globProblem, matchesAny } from "../../src/domain/glob";

describe("matchesAny", () => {
  test.each([
    ["packages/atlas/src/profiles/inheritance.ts", ["packages/atlas/src/profiles/**"], true],
    ["packages/atlas/src/profiles/deep/nested.ts", ["packages/atlas/src/profiles/**"], true],
    ["packages/atlas/src/run.ts", ["packages/atlas/src/profiles/**"], false],
    ["packages/atlas/src/run.ts", ["docs/**", "packages/*/src/*.ts"], true],
    ["src/a.ts", [], false],
  ])("matches %j against %j: %p", (path, globs, expected) => {
    expect(matchesAny(path, globs)).toBe(expected);
  });

  test.each([
    ["packages/ariadne/tests/domain/next.test.ts", true],
    ["src/login.spec.tsx", true],
    ["pkg/server_test.go", true],
    ["tests/fixture.json", true],
    ["src/__tests__/a.ts", true],
    ["test/server.js", true],
    ["src/test-server.mjs", true],
    ["src/server-test.ts", true],
    ["src/test.cjs", true],
    ["app/test_models.py", true],
    ["src/latest.ts", false],
    ["src/contest/result.ts", false],
    ["docs/test-plan.md", false],
  ])("classifies %j with the default test globs: %p", (path, expected) => {
    expect(matchesAny(path, DEFAULT_CONFIG.testGlobs)).toBe(expected);
  });
});

describe("globProblem", () => {
  test.each(["src/**", "**/*.test.*", "src/{a,b}/*.ts", "src/[abc].ts", "src/\\[literal\\].ts", ".ari/designs/*.md"])(
    "accepts %j",
    (glob) => {
      expect(globProblem(glob)).toBeNull();
    },
  );

  test.each([
    ["", "is empty"],
    [" src/**", "has leading or trailing white space"],
    ["!src/**", "must not be negated with a leading !"],
    ["/src/**", "must be relative to the repository root"],
    ["C:\\src\\**", "must be relative to the repository root"],
    ["./src/**", "must not start with ./"],
    ["src/../secrets/**", "must not contain a .. segment"],
    ["src/[ab.ts", "has an unclosed ["],
    ["src/{a,b.ts", "has an unclosed {"],
    ["src/a}.ts", "has an unmatched }"],
    ["src/a\\", "ends with a lone backslash"],
  ])("rejects %j because it %s", (glob, problem) => {
    expect(globProblem(glob)).toBe(problem);
  });
});
