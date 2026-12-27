import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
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
  test("a dry run names the state, and the real run removes it and keeps the trust records", async () => {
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
    expect(existsSync(join(scope.home, ".ari/receipts"))).toBe(false);
    expect(real.report.kept.map((item) => item.what).join("\n")).toContain(
      "the trust records, the permission of 'ari install --presence' and the receipts",
    );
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

  test("an uninstall without a manifest still clears the state once no user target remains", async () => {
    const scope = userScope(repo);
    writeState(scope);
    const before = homeFiles(scope.home);

    const preview = await uninstall(scope, ["--dry-run"]);

    expect(preview.exitCode).toBe(0);
    expect(manifestRow(preview.report)).toMatchObject({ action: "removed", detail: ALL_STATE });
    expect(homeFiles(scope.home)).toEqual(before);

    const real = await uninstall(scope, ["--yes"]);

    expect(real.exitCode).toBe(0);
    expect(manifestRow(real.report)).toMatchObject({ action: "removed", detail: ALL_STATE });
    for (const file of [CACHE, LOCK, NOTICES, SEEN, CLI_STATE]) expect(present(scope, file)).toBe(false);
    expect(present(scope, TRUST)).toBe(true);
  });

  test("an uninstall without a manifest that selects neither the hooks nor everything leaves the state alone", async () => {
    const scope = userScope(repo);
    writeState(scope);
    const before = homeFiles(scope.home);

    const legacy = await uninstall(scope, ["--mcp", "--skills", "--yes"]);

    expect(legacy.exitCode).toBe(0);
    expect(manifestRow(legacy.report)).toBeUndefined();
    expect(homeFiles(scope.home)).toEqual(before);
  });

  test("an uninstall with neither a user target nor user state reports no manifest row", async () => {
    const scope = userScope(repo);
    writeHomeFile(scope, TRUST, "{}\n");
    const before = homeFiles(scope.home);

    const none = await uninstall(scope, ["--yes"]);

    expect(none.exitCode).toBe(0);
    expect(manifestRow(none.report)).toBeUndefined();
    expect(homeFiles(scope.home)).toEqual(before);
  });

  test("an uninstall whose manifest went missing keeps the state while a user target remains", async () => {
    const scope = await installed();
    writeState(scope);
    rmSync(join(scope.home, MANIFEST));
    const before = homeFiles(scope.home);

    const partial = await uninstall(scope, ["--agent", "codex", "--yes"]);

    expect(partial.exitCode).toBe(0);
    expect(manifestRow(partial.report)).toBeUndefined();
    const after = homeFiles(scope.home);
    for (const file of [CACHE, LOCK, NOTICES, SEEN, CLI_STATE]) expect(after[file]).toBe(before[file] ?? "");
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

describe("the user-scope uninstall leaves the home as the install found it", () => {
  function entries(home: string): string[] {
    return readdirSync(home, { recursive: true }).map(String).sort();
  }

  test("removes the directories and empty receipt stores that the install created, and keeps the others", async () => {
    const scope = userScope(repo);
    const settings = writeHomeFile(scope, ".claude/settings.json", '{\n  "theme": "dark"\n}\n');
    const before = homeFiles(scope.home);
    const listed = entries(scope.home);

    const { result } = await userInstallJson(repo, scope, ["--agent", "claude,codex", "--yes"], TERMINAL);
    expect(result.exitCode).toBe(0);
    expect(entries(scope.home)).toEqual(
      expect.arrayContaining([".agents/skills", ".ari/receipts", ".claude/skills", ".codex"]),
    );

    const removed = await uninstall(scope, ["--yes"]);

    expect(removed.exitCode).toBe(0);
    expect(homeFiles(scope.home)).toEqual(before);
    expect(entries(scope.home)).toEqual(listed);
    expect(readFileSync(settings, "utf8")).toBe('{\n  "theme": "dark"\n}\n');
  });

  test("keeps a created directory that holds another file, and a directory that existed before", async () => {
    const scope = userScope(repo);
    mkdirSync(join(scope.home, ".codex"), { recursive: true });

    const { result } = await userInstallJson(repo, scope, ["--agent", "claude,codex", "--yes"], TERMINAL);
    expect(result.exitCode).toBe(0);
    writeHomeFile(scope, ".agents/notes.md", "mine\n");

    const removed = await uninstall(scope, ["--yes"]);

    expect(removed.exitCode).toBe(0);
    expect(existsSync(join(scope.home, ".codex"))).toBe(true);
    expect(existsSync(join(scope.home, ".agents/skills"))).toBe(false);
    expect(readFileSync(join(scope.home, ".agents/notes.md"), "utf8")).toBe("mine\n");
    expect(existsSync(join(scope.home, ".claude"))).toBe(false);
    expect(existsSync(join(scope.home, ".ari"))).toBe(false);
  });
});
