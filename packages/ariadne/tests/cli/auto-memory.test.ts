import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { ari } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { installer, prepareInstallation } from "../helpers/installation";

type Row = {
  kind: string;
  agent: string | null;
  file: string | null;
  key: string | null;
  action: string;
  reason: string | null;
};
type Report = { targets: Row[] };

const SETTINGS = ".claude/settings.json";
const KEY = "autoMemoryEnabled";
const RECEIPT = ".git/ari/settings-keys.json";
const PRIVATE_MODE = 0o600;
const PERMISSION_BITS = 0o777;
const USER_SETTINGS =
  '{\n  // team settings\n  "permissions": { "allow": ["Bash(make test)"] },\n  "model": "opus"\n}\n';
const OTHER_AGENTS = ["codex", "gemini", "cursor", "copilot"];
const RUNTIME_CACHE = /^(?:Library\/Caches|\.cache)\//;

const repo = perTestRepo(() => createRepo({ initialise: false }));
const { install, installJson } = installer<Report>(() => repo);

beforeEach(async () => {
  await prepareInstallation(repo);
});

function settings(): Record<string, unknown> {
  return Bun.JSONC.parse(repo.read(SETTINGS)) as Record<string, unknown>;
}

function receipt(): Record<string, Record<string, unknown>> | null {
  const path = join(repo.root, RECEIPT);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
}

function memoryRow(report: Report): Row | undefined {
  return report.targets.find((row) => row.kind === "memory");
}

function filesHolding(directory: string, text: string): string[] {
  return readdirSync(directory, { recursive: true })
    .map(String)
    .filter((file) => !RUNTIME_CACHE.test(file) && !file.startsWith(".git/objects"))
    .filter((file) => statSync(join(directory, file)).isFile())
    .filter((file) => readFileSync(join(directory, file), "utf8").includes(text))
    .map((file) => relative(directory, join(directory, file)));
}

function expectRecorded(): void {
  expect(receipt()).toEqual({ [SETTINGS]: { [KEY]: false } });
  expect(statSync(join(repo.root, RECEIPT)).mode & PERMISSION_BITS).toBe(PRIVATE_MODE);
}

describe("Claude Code's auto memory setting", () => {
  test("ari install writes the key into a new settings file, records it and reports a memory target", async () => {
    const { report, result } = await installJson(["--agent", "claude", "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(memoryRow(report)).toMatchObject({
      action: "created",
      agent: "claude",
      file: SETTINGS,
      key: KEY,
      kind: "memory",
    });
    expect(settings()[KEY]).toBe(false);
    expect(settings().hooks).toBeDefined();
    expectRecorded();
  });

  test.each([
    ["a fresh repository", false],
    ["a repository that ari already set up", true],
  ])(
    "in %s, ari install --agent claude --hooks adds the key beside the hooks and keeps every other byte of the user's settings",
    async (_name, setUp) => {
      if (setUp) expect((await ari(repo, ["install"])).exitCode).toBe(0);
      repo.write(SETTINGS, USER_SETTINGS);
      const args = ["install", "--agent", "claude", "--hooks"];

      const result = await ari(repo, args);

      expect(result.exitCode).toBe(0);
      const text = repo.read(SETTINGS);
      expect(
        text.startsWith('{\n  // team settings\n  "permissions": { "allow": ["Bash(make test)"] },\n  "model": "opus"'),
      ).toBe(true);
      expect(settings()).toMatchObject({ [KEY]: false, model: "opus", permissions: { allow: ["Bash(make test)"] } });
      expectRecorded();
    },
  );

  test("a second run changes no byte, --dry-run writes nothing and --check fails while the key is missing", async () => {
    expect((await installJson(["--agent", "claude", "--yes"])).result.exitCode).toBe(0);
    const before = repo.read(SETTINGS);

    const again = await installJson(["--agent", "claude", "--yes"]);
    expect(memoryRow(again.report)?.action).toBe("unchanged");
    expect(repo.read(SETTINGS)).toBe(before);

    const withoutKey = settings();
    delete withoutKey[KEY];
    repo.write(SETTINGS, `${JSON.stringify(withoutKey, null, 2)}\n`);
    const missing = repo.read(SETTINGS);

    const planned = await installJson(["--agent", "claude", "--hooks", "--dry-run"]);
    expect(memoryRow(planned.report)?.action).toBe("updated");
    expect(repo.read(SETTINGS)).toBe(missing);

    expect((await install(["--agent", "claude", "--hooks", "--check"])).exitCode).toBe(1);
    expect((await install(["--agent", "claude", "--hooks", "--yes"])).exitCode).toBe(0);
    expect((await install(["--agent", "claude", "--hooks", "--check"])).exitCode).toBe(0);
  });

  test.each([
    [true, "skipped"],
    [false, "unchanged"],
  ])("a value the user set (%p) stays as it is and is not recorded", async (value, action) => {
    repo.write(SETTINGS, `{\n  "${KEY}": ${value}\n}\n`);

    const { report, result } = await installJson(["--agent", "claude", "--yes"]);

    expect(result.exitCode).toBe(0);
    const row = memoryRow(report);
    expect(row?.action).toBe(action);
    if (value) expect(row?.reason).toBe(`${SETTINGS} sets ${KEY} itself; ari leaves a value you set`);
    expect(settings()[KEY]).toBe(value);
    expect(receipt()?.[SETTINGS]).toBeUndefined();

    expect((await ari(repo, ["uninstall", "--yes"])).exitCode).toBe(0);
    expect(settings()[KEY]).toBe(value);
  });

  test.each([
    ["ari uninstall --yes", ["uninstall", "--yes"]],
    ["ari uninstall --agent claude --hooks --yes", ["uninstall", "--agent", "claude", "--hooks", "--yes"]],
  ])("%s restores an unedited file byte for byte and clears the receipt", async (_name, args) => {
    repo.write(SETTINGS, USER_SETTINGS);
    expect((await installJson(["--agent", "claude", "--yes"])).result.exitCode).toBe(0);

    expect((await ari(repo, args)).exitCode).toBe(0);

    expect(repo.read(SETTINGS)).toBe(USER_SETTINGS);
    expect(receipt()?.[SETTINGS]).toBeUndefined();
  });

  test.each([
    ["ari uninstall --yes", ["uninstall", "--yes"]],
    ["ari uninstall --agent claude --hooks --yes", ["uninstall", "--agent", "claude", "--hooks", "--yes"]],
  ])("%s after an edit removes the hooks, and the key only while it is still false", async (_name, args) => {
    expect((await installJson(["--agent", "claude", "--yes"])).result.exitCode).toBe(0);
    repo.write(SETTINGS, `${JSON.stringify({ ...settings(), theme: "dark" }, null, 2)}\n`);

    expect((await ari(repo, args)).exitCode).toBe(0);
    expect(settings()).toEqual({ theme: "dark" });
    expect(receipt()?.[SETTINGS]).toBeUndefined();

    expect((await installJson(["--agent", "claude", "--yes"])).result.exitCode).toBe(0);
    repo.write(SETTINGS, `${JSON.stringify({ ...settings(), [KEY]: true }, null, 2)}\n`);

    expect((await ari(repo, args)).exitCode).toBe(0);
    expect(settings()).toEqual({ [KEY]: true, theme: "dark" });
    expect(receipt()?.[SETTINGS]).toBeUndefined();
  });

  test.each([
    ["ari uninstall --yes", ["uninstall", "--yes"]],
    ["ari uninstall --agent claude --hooks --yes", ["uninstall", "--agent", "claude", "--hooks", "--yes"]],
  ])("%s removes the key it wrote after the hook entries went by hand", async (_name, args) => {
    repo.write(SETTINGS, '{"theme":"dark"}\n');
    expect((await installJson(["--agent", "claude", "--yes"])).result.exitCode).toBe(0);
    const withoutHooks = settings();
    delete withoutHooks.hooks;
    repo.write(SETTINGS, `${JSON.stringify(withoutHooks, null, 2)}\n`);
    const edited = repo.read(SETTINGS);

    const preview = await ari(repo, ["uninstall", "--dry-run", "--json"]);
    expect(preview.exitCode).toBe(0);
    expect(memoryRow(JSON.parse(preview.stdout) as Report)).toMatchObject({ action: "removed", reason: null });
    expect(repo.read(SETTINGS)).toBe(edited);

    expect((await ari(repo, args)).exitCode).toBe(0);
    expect(settings()).toEqual({ theme: "dark" });
    expect(receipt()?.[SETTINGS]).toBeUndefined();
  });

  test("installing for the other agents writes the key nowhere", async () => {
    const { result } = await installJson(["--agent", OTHER_AGENTS.join(","), "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(filesHolding(repo.root, KEY)).toEqual([]);
    expect(filesHolding(join(repo.parent, "home"), KEY)).toEqual([]);
    expect(receipt()).toBeNull();
  });
});
