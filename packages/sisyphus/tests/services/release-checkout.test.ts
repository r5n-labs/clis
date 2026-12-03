import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { initRepository, runProcess } from "@r5n/cli-core/testing";

const EXECUTABLE_MODE = 0o755;
const TRACKED_FILE_COUNT = 25;
const RELEASE_SOURCE_PATH = resolve(import.meta.dir, "../../src/services/ReleaseSource.ts");
const CORE_PATH = resolve(import.meta.dir, "../../../core/index.ts");
const roots: string[] = [];

function fixture() {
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
  initRepository(repo, { commit: "chore: initial" });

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

async function validate(f: ReturnType<typeof fixture>) {
  const source = `
import { Exit } from ${JSON.stringify(CORE_PATH)};
import { validateReleaseCheckout } from ${JSON.stringify(RELEASE_SOURCE_PATH)};
try { await validateReleaseCheckout(); console.log("valid"); }
catch (error) { console.log(error instanceof Exit ? error.message : "unexpected: " + error.message); }
`;
  const { stdout } = await runProcess([process.execPath, "--eval", source], {
    cwd: f.repo,
    env: { ...process.env, PATH: `${f.bin}:${process.env.PATH}` },
  });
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
    const f = fixture();

    const result = await validate(f);

    expect(result.output).toBe("valid");
    expect(result.hashCalls).toEqual(["hash-object --stdin-paths"]);
  });

  test("still detects a modified tracked file", async () => {
    const f = fixture();
    writeFileSync(join(f.repo, "src/file-7.ts"), "export const value = 'changed';\n");

    expect((await validate(f)).output).toBe("Release source path differs from the Git index: src/file-7.ts");
  });

  test("still detects a modified file whose name needs quoting on stdin", async () => {
    const f = fixture();
    writeFileSync(join(f.repo, '"quoted".txt'), "changed\n");

    expect((await validate(f)).output).toBe('Release source path differs from the Git index: "quoted".txt');
  });
});
