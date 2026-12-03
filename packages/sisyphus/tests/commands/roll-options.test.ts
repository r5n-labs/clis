import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runSis } from "../helpers/cli";

let fixture: string;

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), "sisyphus-roll-options-"));
});

afterEach(() => {
  rmSync(fixture, { force: true, recursive: true });
});

describe("roll option errors", () => {
  test("reports misspelled options as a JSON usage error before release preflight", async () => {
    const { exitCode, stderr, stdout } = await runSis(["roll", "--dry-rum", "--json"], { cwd: fixture });
    expect(exitCode).toBe(2);
    expect(JSON.parse(stdout)).toMatchObject({
      error: { _tag: "UsageError", exitCode: 2, message: "Unknown option: --dry-rum" },
    });
    expect(stderr).toContain("Unknown option: --dry-rum");
    expect(existsSync(join(fixture, ".sisyphus"))).toBe(false);
  });
});
