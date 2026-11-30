import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const EXECUTABLE_MODE = 0o755;
const TRACKED_FILE_COUNT = 25;
const RELEASE_SOURCE_PATH = resolve(import.meta.dir, "../../src/services/ReleaseSource.ts");
const CORE_PATH = resolve(import.meta.dir, "../../../core/index.ts");
const roots: string[] = [];

async function git(cwd: string, args: string[]): Promise<void> {
  const child = Bun.spawn(["git", ...args], { cwd, stderr: "pipe", stdout: "pipe" });
  const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  if (exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${stderr}`);
}

async function fixture() {
  const root = mkdtempSync(join(tmpdir(), "sisyphus-checkout-"));
  roots.push(root);
  const repo = join(root, "repo");
  mkdirSync(join(repo, "src"), { recursive: true });
  for (let index = 0; index < TRACKED_FILE_COUNT; index++) {
    writeFileSync(join(repo, "src", `file-${index}.ts`), `export const value = ${index};\n`);
  }
  writeFileSync(join(repo, '"quoted".txt'), "quoted\n");
  writeFileSync(join(repo, "line\nbreak\\tab\t.txt"), "escaped\n");
  writeFileSync(join(repo, "crlf.txt"), "one\r\ntwo\r\n");
  writeFileSync(join(repo, ".gitattributes"), "crlf.txt text eol=crlf\n");
  await git(repo, ["init", "-q"]);
  await git(repo, ["config", "user.name", "Fixture"]);
  await git(repo, ["config", "user.email", "fixture@example.com"]);
  await git(repo, ["config", "commit.gpgsign", "false"]);
  await git(repo, ["add", "."]);
  await git(repo, ["commit", "-q", "-m", "chore: initial"]);

  const bin = join(root, "bin");
  const log = join(root, "git-calls");
  mkdirSync(bin);
  writeFileSync(log, "");
  writeFileSync(
    join(bin, "git"),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> ${JSON.stringify(log)}\nexec ${JSON.stringify(Bun.which("git"))} "$@"\n`,
    { mode: EXECUTABLE_MODE },
  );
  return { bin, log, repo };
}

async function validate(f: Awaited<ReturnType<typeof fixture>>) {
  const source = `
import { Exit } from ${JSON.stringify(CORE_PATH)};
import { validateReleaseCheckout } from ${JSON.stringify(RELEASE_SOURCE_PATH)};
try { await validateReleaseCheckout(); console.log("valid"); }
catch (error) { console.log(error instanceof Exit ? error.message : "unexpected: " + error.message); }
`;
  const child = Bun.spawn([process.execPath, "--eval", source], {
    cwd: f.repo,
    env: { ...process.env, PATH: `${f.bin}:${process.env.PATH}` },
    stderr: "pipe",
    stdout: "pipe",
  });
  const [stdout] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  const hashCalls = readFileSync(f.log, "utf8")
    .split("\n")
    .filter((line) => line.startsWith("hash-object"));
  return { hashCalls, output: stdout.trim() };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

describe("validateReleaseCheckout", () => {
  test("hashes the working tree in one git process instead of one per tracked file", async () => {
    const f = await fixture();

    const result = await validate(f);

    expect(result.output).toBe("valid");
    expect(result.hashCalls).toEqual(["hash-object --stdin-paths"]);
  });

  test("still detects a modified tracked file", async () => {
    const f = await fixture();
    writeFileSync(join(f.repo, "src/file-7.ts"), "export const value = 'changed';\n");

    expect((await validate(f)).output).toBe("Release source path differs from the Git index: src/file-7.ts");
  });

  test("still detects a modified file whose name needs quoting on stdin", async () => {
    const f = await fixture();
    writeFileSync(join(f.repo, '"quoted".txt'), "changed\n");

    expect((await validate(f)).output).toBe('Release source path differs from the Git index: "quoted".txt');
  });
});
