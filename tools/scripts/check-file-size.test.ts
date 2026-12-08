import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runProcess } from "./test-support";

const SCRIPT = join(import.meta.dir, "check-file-size.ts");
const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const LIMIT = 1000;
const OVER_LIMIT = LIMIT + 1;
const FAR_OVER_LIMIT = LIMIT * 2;
const GIT_LOCATION_VARIABLES = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"];

let fixture: string;
let repository: string;

function scriptEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env, GIT_CEILING_DIRECTORIES: fixture };
  for (const name of GIT_LOCATION_VARIABLES) delete env[name];
  return env;
}

function lines(count: number, finalNewline = true): string {
  const body = Array.from({ length: count }, (_, index) => `export const value${index} = ${index};`).join("\n");
  return finalNewline ? `${body}\n` : body;
}

function writeFile(path: string, content: string): void {
  const absolute = join(repository, path);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
}

async function git(...args: string[]): Promise<void> {
  const result = await runProcess(["git", ...args], { cwd: repository, env: scriptEnv() });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
}

async function commitAll(): Promise<void> {
  await git("add", "-A");
  await git("-c", "commit.gpgsign=false", "commit", "-q", "-m", "fixture");
}

async function runScript(cwd = repository) {
  return await runProcess([process.execPath, SCRIPT], { cwd, env: scriptEnv() });
}

beforeEach(async () => {
  fixture = mkdtempSync(join(tmpdir(), "r5n-file-size-"));
  repository = join(fixture, "repository");
  mkdirSync(repository);
  await git("init", "-q", "-b", "main");
  await git("config", "user.email", "fixture@test.local");
  await git("config", "user.name", "Fixture Test");
});

afterEach(() => {
  rmSync(fixture, { force: true, recursive: true });
});

describe("tracked TypeScript over the limit", () => {
  test("fails and names every oversized file by its unquoted repository path, line count and limit", async () => {
    writeFile("src/dir with space/zażółć.ts", lines(OVER_LIMIT));
    writeFile("src/view.tsx", lines(FAR_OVER_LIMIT));
    writeFile("src/small.ts", lines(LIMIT));
    await commitAll();

    const result = await runScript();

    expect(result.exitCode).toBe(1);
    const reported = result.stderr.split("\n");
    expect(reported).toContain(`src/dir with space/zażółć.ts: ${OVER_LIMIT} lines, over the ${LIMIT}-line limit`);
    expect(reported).toContain(`src/view.tsx: ${FAR_OVER_LIMIT} lines, over the ${LIMIT}-line limit`);
    expect(result.stderr).not.toContain("small.ts");
    expect(result.stderr).not.toContain('"');
  });

  test.each([
    ["with a final newline", true],
    ["without a final newline", false],
  ])("counts lines as an editor shows them, %s", async (_label, finalNewline) => {
    writeFile("src/at-limit.ts", lines(LIMIT, finalNewline));
    await commitAll();
    expect((await runScript()).exitCode).toBe(0);

    writeFile("src/at-limit.ts", lines(OVER_LIMIT, finalNewline));
    await commitAll();
    const result = await runScript();
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`src/at-limit.ts: ${OVER_LIMIT} lines`);
  });

  test("counts a file that is staged but not yet committed", async () => {
    writeFile("src/small.ts", lines(1));
    await commitAll();
    writeFile("src/staged.ts", lines(OVER_LIMIT));
    await git("add", "src/staged.ts");

    const result = await runScript();

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`src/staged.ts: ${OVER_LIMIT} lines`);
  });
});

describe("files the check ignores", () => {
  test("passes and reports the count when untracked, ignored and non-TypeScript files are long", async () => {
    writeFile(".gitignore", "ignored/\n");
    writeFile("src/a.ts", lines(LIMIT));
    writeFile("src/b.tsx", lines(1));
    writeFile("src/long.js", lines(FAR_OVER_LIMIT));
    writeFile("data/long.json", lines(FAR_OVER_LIMIT));
    writeFile("docs/long.md", lines(FAR_OVER_LIMIT));
    await commitAll();
    writeFile("src/untracked.ts", lines(FAR_OVER_LIMIT));
    writeFile("ignored/generated.ts", lines(FAR_OVER_LIMIT));

    const result = await runScript();

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Checked 2 tracked TypeScript files");
    expect(result.stderr).toBe("");
  });

  test("skips a tracked file that was deleted from the working tree", async () => {
    writeFile("src/kept.ts", lines(1));
    writeFile("src/deleted.ts", lines(FAR_OVER_LIMIT));
    await commitAll();
    rmSync(join(repository, "src/deleted.ts"));

    const result = await runScript();

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Checked 1 tracked TypeScript files");
  });
});

describe("where the check runs", () => {
  test("fails outside a git repository with the failed git call and git's stderr", async () => {
    const outside = join(fixture, "outside");
    mkdirSync(outside);

    const result = await runScript(outside);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("git ls-files");
    expect(result.stderr).toContain("not a git repository");
  });

  test("passes on this repository's own checkout", async () => {
    const result = await runProcess([process.execPath, SCRIPT], { cwd: REPOSITORY_ROOT, env: { ...process.env } });

    expect(result.stderr).toBe("");
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/^Checked \d+ tracked TypeScript files/);
  });
});
