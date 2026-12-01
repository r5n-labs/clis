import { expect, test } from "bun:test";
import { writeJson } from "../../src/storage/EvaluationStore";
import { cli, fixture } from "../helpers";

function git(cwd: string, ...args: string[]): void {
  const result = Bun.spawnSync(["git", ...args], {
    cwd,
    env: { ...Bun.env, GIT_CONFIG_NOSYSTEM: "1" },
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode) throw new Error(result.stderr.toString());
}

test("a baseline file with invalid syntax is supplied as text instead of blocking change reviews", async () => {
  const f = fixture("all");
  writeJson(f.loaded.path, f.loaded.config);
  f.write("a.ts", "export function stable() { return 1; }\n");
  f.write("b.ts", "export function broken( { return 2;\n");
  git(f.loaded.root, "init", "--quiet");
  git(f.loaded.root, "add", ".");
  git(
    f.loaded.root,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--quiet",
    "-m",
    "broken baseline",
  );
  f.write("b.ts", "export function repaired() { return 2; }\n");
  const result = await cli(f.loaded.root, ["check", "--config", f.loaded.path, "--base", "HEAD", "--json"]);
  expect(result.stderr).not.toContain("syntax not understood");
  expect(result.code).toBe(0);
  const change = JSON.parse(result.stdout).results.find(
    (item: { group: string; path: string }) => item.group === "changes" && item.path === "b.ts",
  );
  expect(change?.status).toBe("pending");
  expect(change?.contextReview.notes).toContainEqual(
    expect.stringMatching(/^baseline [a-f0-9]{12}:b\.ts could not be parsed/),
  );
});
