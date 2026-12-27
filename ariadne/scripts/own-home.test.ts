import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireInside, requireOwnHome } from "./own-home";

const base = mkdtempSync(join(tmpdir(), "ariadne-own.blood-tmp-"));
const own = join(base, "own");
mkdirSync(own);
symlinkSync(base, join(own, "up"));
symlinkSync(join(base, "none"), join(own, "dangling"));
afterAll(() => rmSync(base, { force: true, recursive: true }));

describe("the home of a query", () => {
  test.each(["", "home", "home/../beside"])("may be %p in the fixture", (home) => {
    expect(() => requireOwnHome(own, { HOME: join(own, home), TMPDIR: own })).not.toThrow();
  });

  test.each(["..", "../own-too", "up", "up/home", "dangling", "dangling/home"])("may not be %p", (home) => {
    expect(() => requireOwnHome(own, { HOME: `${own}/${home}`, TMPDIR: own })).toThrow("lies outside");
  });

  test("may not be the one of the account, and nothing else of a user may lie outside", () => {
    expect(() => requireOwnHome(own, { TMPDIR: own })).toThrow("lies outside");
    expect(() => requireOwnHome(own, { HOME: own })).toThrow("lies outside");
    for (const name of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "GIT_CONFIG_GLOBAL", "XDG_CONFIG_HOME"]) {
      expect(() => requireOwnHome(own, { HOME: own, TMPDIR: own, [name]: base })).toThrow("lies outside");
    }
  });

  test("belongs to a temporary directory of a test", () => {
    expect(() => requireOwnHome("/usr", { HOME: "/usr", TMPDIR: "/usr" })).toThrow("no temporary directory");
  });

  test("bounds the paths that a query changes", () => {
    expect(() => requireInside(own, "main/.ari")).not.toThrow();
    expect(() => requireInside(own, "../own-too")).toThrow("lies outside");
    expect(() => requireInside(own, "up/x")).toThrow("lies outside");
  });
});
