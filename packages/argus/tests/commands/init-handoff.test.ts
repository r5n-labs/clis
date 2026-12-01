import { expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { cli, fixture } from "../helpers";

async function runNext(cwd: string, command: string) {
  const child = Bun.spawn(["sh", "-c", `argus() { "$ARGUS_BUN" "$ARGUS_SOURCE" "$@"; }\n${command} --json`], {
    cwd,
    env: {
      ...process.env,
      TYPESAFE_API_KEY: "",
      ARGUS_BUN: process.execPath,
      ARGUS_SOURCE: resolve(import.meta.dir, "../../src/cli.ts"),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, code };
}

function commitAll(cwd: string): void {
  for (const args of [
    ["init", "--quiet"],
    ["add", "."],
    [
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--quiet",
      "-m",
      "fixture",
    ],
  ]) {
    const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
    if (result.exitCode) throw new Error(result.stderr.toString());
  }
}

test("init emits a runnable next command for config paths with spaces and shell punctuation", async () => {
  const f = fixture();
  f.write("value.ts", "export function value() { return 1; }");
  const path = join(f.directory, "reviewer's state $(false)", "config.json");
  const initialised = await cli(f.loaded.root, ["init", "--config", path]);
  expect(initialised.code).toBe(0);
  const command = initialised.stdout.match(/argus check --config .+/)?.[0];
  if (!command) throw new Error("Missing next command");
  const { stdout, stderr, code } = await runNext(f.loaded.root, command);
  expect({ code, stderr }).toEqual({ code: 0, stderr: "" });
  expect(JSON.parse(stdout).summary).toMatchObject({ files: 1, targets: 1, pending: 1 });
});

test("init for the all preset hands over a next command that supplies the required Git base", async () => {
  const f = fixture();
  f.write("value.ts", "export function value() { return 1; }");
  commitAll(f.loaded.root);
  const path = join(f.directory, "state", "config.json");
  const initialised = await cli(f.loaded.root, ["init", "--config", path, "--preset", "all", "--json"]);
  expect(initialised.code).toBe(0);
  const document = JSON.parse(initialised.stdout);
  expect(document).toMatchObject({ config: path, preset: "all" });
  expect(document.next).toEndWith("--base HEAD");
  const next = await runNext(f.loaded.root, document.next);
  expect({ code: next.code, stderr: next.stderr }).toEqual({ code: 0, stderr: "" });
  expect(JSON.parse(next.stdout).summary.files).toBe(1);
});
