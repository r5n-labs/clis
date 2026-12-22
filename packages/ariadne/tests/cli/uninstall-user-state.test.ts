import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import {
  homeFiles,
  type UserScope,
  userInstallJson,
  userRunJson,
  userScope,
  writeHomeFile,
} from "../helpers/user-scope";

type Row = { kind: string; file: string | null; action: string; detail: string | null; hint: string | null };
type Report = { ok: boolean; targets: Row[]; kept: { what: string }[] };

const MANIFEST = ".ari/user-install.json";
const CACHE = ".ari/update.json";
const LOCK = ".ari/update.lock";
const NOTICES = ".ari/notices.json";
const SEEN = ".ari/seen.json";
const CLI_STATE = ".ari/cli-state.json";
const TRUST = ".ari/trust/record.json";
const TERMINAL = { terminal: true };
const UNINSTALL = ["uninstall", "--scope", "user"];
const ALL_STATE =
  "with the user state: ~/.ari/update.json, ~/.ari/update.lock, ~/.ari/notices.json, ~/.ari/seen.json, the updates key of ~/.ari/cli-state.json";

const repo = perTestRepo(() => createRepo({ initialise: false }));

async function installed(): Promise<UserScope> {
  const scope = userScope(repo);
  const { result } = await userInstallJson(repo, scope, ["--yes"], TERMINAL);
  if (result.exitCode !== 0) throw new Error(`the user install failed: ${result.stderr}${result.stdout}`);
  return scope;
}

function writeState(scope: UserScope, cliState: object = { updates: "off" }): void {
  writeHomeFile(scope, CACHE, '{"schema":1}\n');
  writeHomeFile(scope, LOCK, "lock\n");
  writeHomeFile(scope, NOTICES, "{}\n");
  writeHomeFile(scope, SEEN, '{"claude":"2026-12-01T00:00:00.000Z"}\n');
  writeHomeFile(scope, CLI_STATE, `${JSON.stringify(cliState)}\n`);
  writeHomeFile(scope, TRUST, "{}\n");
}

async function uninstall(scope: UserScope, args: readonly string[]): Promise<{ exitCode: number; report: Report }> {
  const { report, result } = await userRunJson<Report>(repo, scope, [...UNINSTALL, ...args], TERMINAL);
  return { exitCode: result.exitCode, report };
}

function manifestRow(report: Report): Row | undefined {
  return report.targets.find((row) => row.kind === "manifest");
}

function present(scope: UserScope, file: string): boolean {
  return existsSync(join(scope.home, file));
}

describe("the user-scope uninstall clears the user state with the manifest", () => {
  test("a dry run names the state, and the real run removes it and keeps the trust records and receipts", async () => {
    const scope = await installed();
    writeState(scope);
    const before = homeFiles(scope.home);

    const preview = await uninstall(scope, ["--dry-run"]);

    expect(preview.exitCode).toBe(0);
    expect(manifestRow(preview.report)).toMatchObject({ action: "removed", detail: ALL_STATE });
    expect(homeFiles(scope.home)).toEqual(before);

    const real = await uninstall(scope, ["--yes"]);

    expect(real.exitCode).toBe(0);
    expect(manifestRow(real.report)).toMatchObject({ action: "removed", detail: ALL_STATE });
    for (const file of [MANIFEST, CACHE, LOCK, NOTICES, SEEN, CLI_STATE]) expect(present(scope, file)).toBe(false);
    expect(present(scope, TRUST)).toBe(true);
    expect(existsSync(join(scope.home, ".ari/receipts"))).toBe(true);
    expect(real.report.kept.map((item) => item.what).join("\n")).toContain("the trust records and the receipts");
  });

  test("names only what exists, keeps the other keys of cli-state.json, and gives no detail without state", async () => {
    const scope = await installed();
    writeHomeFile(scope, NOTICES, "{}\n");
    writeHomeFile(scope, CLI_STATE, `${JSON.stringify({ other: 1, updates: "off" })}\n`);

    const real = await uninstall(scope, ["--yes"]);

    expect(manifestRow(real.report)?.detail).toBe(
      "with the user state: ~/.ari/notices.json, the updates key of ~/.ari/cli-state.json",
    );
    expect(JSON.parse(readFileSync(join(scope.home, CLI_STATE), "utf8"))).toEqual({ other: 1 });

    const bare = await installed();
    const again = await uninstall(bare, ["--yes"]);
    expect(manifestRow(again.report)).toMatchObject({ action: "removed", detail: null });
  });

  test("an uninstall that leaves a user target leaves the state alone", async () => {
    const scope = await installed();
    writeState(scope);
    const before = homeFiles(scope.home);

    const partial = await uninstall(scope, ["--agent", "codex", "--yes"]);

    expect(manifestRow(partial.report)).toMatchObject({ action: "restored" });
    const after = homeFiles(scope.home);
    for (const file of [CACHE, LOCK, NOTICES, SEEN, CLI_STATE]) expect(after[file]).toBe(before[file] ?? "");
  });

  test("an uninstall without a user install leaves the state alone", async () => {
    const scope = userScope(repo);
    writeState(scope);
    const before = homeFiles(scope.home);

    const none = await uninstall(scope, ["--yes"]);

    expect(none.exitCode).toBe(0);
    expect(manifestRow(none.report)).toBeUndefined();
    expect(homeFiles(scope.home)).toEqual(before);
  });

  test("a state file that cannot be removed fails the row, keeps the manifest and is retried", async () => {
    const scope = await installed();
    mkdirSync(join(scope.home, NOTICES, "inside"), { recursive: true });

    const failed = await uninstall(scope, ["--yes"]);

    expect(failed.exitCode).toBe(1);
    expect(manifestRow(failed.report)).toMatchObject({ action: "failed" });
    expect(manifestRow(failed.report)?.hint).not.toBeNull();
    expect(present(scope, MANIFEST)).toBe(true);
  });
});
