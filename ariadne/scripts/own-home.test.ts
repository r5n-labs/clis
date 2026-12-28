import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { requireInside, requireOwnHome } from "./own-home";

const INSTALLATION_PLACES = 40;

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

const checkout = process.env.ARIADNE_CHECKOUT ?? join(import.meta.dir, "../..");
const hasTheSources = existsSync(join(checkout, "packages/ariadne/src/cli.ts"));

describe.skipIf(!hasTheSources)("an installation for a user", () => {
  const world = join(base, "world");
  const outside = join(base, "outside");
  mkdirSync(world);
  mkdirSync(outside);

  const ask = (query: string, given: unknown): string[] => {
    const input = join(base, `${query}.json`);
    writeFileSync(input, JSON.stringify(given));
    const script = join(import.meta.dir, "reference.ts");
    const argv = [process.execPath, "--no-env-file", "--config=/dev/null", script, checkout, query, input];
    const { exitCode, stderr, stdout } = Bun.spawnSync(argv, { cwd: world, env: { HOME: world, TMPDIR: world } });
    if (exitCode !== 0) throw new Error(`${query} failed: ${stderr}`);
    return stdout.toString().split("\n");
  };

  const link = (path: string, target: string): void => {
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(target, path);
  };

  test("starts only when each of its paths lies in the fixture", () => {
    const [, ...lines] = ask("installation-places", [{}]);
    const places = lines.map((line) => line.slice(line.indexOf("<dir>/") + "<dir>/".length));
    expect(places.length).toBeGreaterThan(INSTALLATION_PLACES);
    places.forEach((place, index) => {
      link(join(world, `out-${index}`, place), outside);
      link(join(world, `in-${index}`, place), join(world, `in-${index}`, "elsewhere"));
    });
    const names = places.flatMap((_, index) => [`out-${index}`, `in-${index}`]);
    const answers = ask(
      "installation-guard",
      names.map((name) => [name, {}]),
    );
    expect(answers).toEqual(names.map((name) => `${name} ${name.startsWith("out-") ? "refused" : "inside"}`));
    expect(readdirSync(outside)).toEqual([]);
  });

  test("ends nowhere outside, whatever directories ari remembers", () => {
    const made = (name: string, directory: string): void => {
      const receipts = join(world, name, ".ari/receipts");
      mkdirSync(receipts, { recursive: true });
      writeFileSync(join(receipts, "user-directories.json"), JSON.stringify([directory]));
    };
    made("made-in", join(world, "made-in/.claude"));
    made("made-out", outside);
    const answers = ask("installation-guard", [
      ["made-in", {}],
      ["made-out", {}],
    ]);
    expect(answers).toEqual(["made-in inside", "made-out refused"]);
  });
});
