import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { gitSync, initRepository } from "@r5n/cli-core/testing";
import { cli, fixture } from "../helpers";
import { DOWN, ENTER, ESCAPE, interactive } from "../terminal";

async function changeFixture() {
  const f = fixture();
  expect((await cli(f.loaded.root, ["init", "--preset", "all"])).code).toBe(0);
  initRepository(f.loaded.root);
  gitSync(f.loaded.root, "commit", "--allow-empty", "--quiet", "-m", "fixture");
  return f;
}

test("interactive check and run accept a Git base from the root menu", async () => {
  const f = await changeFixture();
  const output = await interactive(
    f.loaded.root,
    ["-i"],
    [
      { prompt: "What would you like to do?", keys: [DOWN, DOWN, ENTER] },
      { prompt: "Git base revision for change questions", keys: ["HEAD", ENTER] },
      { prompt: "What would you like to do?", keys: [DOWN, ENTER], contains: "0 checked" },
      { prompt: "Git base revision for change questions", keys: ["HEAD", ENTER] },
      { prompt: "What would you like to do?", keys: [ESCAPE], contains: "--base HEAD" },
    ],
  );
  expect(output).not.toContain("Change questions require --base");
  expect(output).toContain("Report:");
  expect(existsSync(join(f.loaded.root, ".argus", "cache", "run.lock"))).toBe(false);
});

test.each(["check", "run"])("direct %s cancellation leaves review state untouched", async (command) => {
  const f = await changeFixture();
  await interactive(f.loaded.root, [command], [{ prompt: "Git base revision for change questions", keys: [ESCAPE] }]);
  expect(existsSync(join(f.loaded.root, ".argus", "cache"))).toBe(false);
  expect(existsSync(join(f.loaded.root, ".argus", "reports"))).toBe(false);
  const headless = await cli(f.loaded.root, [command]);
  expect(headless.code).toBe(2);
  expect(headless.stdout + headless.stderr).toContain("Change questions require --base");
});
