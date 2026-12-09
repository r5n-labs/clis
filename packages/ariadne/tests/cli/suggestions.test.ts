import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HOOK_FILES } from "../fixtures/ari-0.7/hooks";
import { writeLegacy } from "../helpers/ari-0.7";
import { type AriOptions, ari, ariJson, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { type ContractFields, contractText } from "../helpers/tasks";

type Suggestion = { command: string; reason: string };

const EXECUTABLE_MODE = 0o755;
const MAX_TASKS = 100;
const FILE_CAP = 256 * 1024;
const NEAR_FILE_CAP = 220 * 1024;
const FILES_PAST_TOTAL = 10;
const MAX_REASON = 120;
const SETTINGS = ".claude/settings.json";
const FIELDS: ContractFields = {
  checks: { feature: { run: "test -f src/feature.txt" } },
  criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
  scope: ["src/**"],
  title: "Add the feature",
};

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }, { initialise: false }));

async function suggested(options: AriOptions = {}): Promise<Suggestion[]> {
  const result = await ari(repo, ["--help", "--json"], options);
  expect(result.exitCode).toBe(0);
  return (JSON.parse(result.stdout) as { suggestions: Suggestion[] }).suggestions;
}

async function commands(options: AriOptions = {}): Promise<string[]> {
  return (await suggested(options)).map((suggestion) => suggestion.command);
}

async function installed(): Promise<void> {
  await expectOk(repo, ["install"]);
  await repo.commitAll("install");
}

async function readyTask(title: string, fields: Partial<ContractFields> = {}): Promise<string> {
  const { contractPath, id } = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", title]);
  repo.write(contractPath, contractText({ ...FIELDS, ...fields, title }));
  await repo.commitAll(`contract ${id}`);
  await expectOk(repo, ["task", id, "--ready"]);
  await repo.commitAll(`ready ${id}`);
  return id;
}

function claudeHooks(): string {
  const captured = HOOK_FILES.claude;
  if (captured === undefined) throw new Error("no captured Claude hooks");
  return captured.text;
}

function memorySetting(path: string, value: boolean): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, `${JSON.stringify({ autoMemoryEnabled: value })}\n`);
}

describe("where ari suggests nothing for the project", () => {
  test("outside a git repository, with GIT_DIR or GIT_WORK_TREE set, and the state rows with GIT_COMMON_DIR set", async () => {
    const outside = mkdtempSync(join(tmpdir(), "ari-outside-"));
    try {
      expect(await suggested({ cwd: outside })).toEqual([]);
    } finally {
      rmSync(outside, { force: true, recursive: true });
    }
    expect(await commands()).toEqual(["ari install"]);
    expect(await suggested({ env: { GIT_DIR: join(repo.root, ".git") } })).toEqual([]);
    expect(await suggested({ env: { GIT_WORK_TREE: repo.root } })).toEqual([]);

    writeLegacy(repo, "project", { mcp: false });
    expect(await commands({ env: { GIT_COMMON_DIR: join(repo.root, ".git") } })).toEqual([
      "ari uninstall --skills --yes",
    ]);
  });
});

describe("the state row", () => {
  test("names ari install without .ari/, and ari doctor with the broken file", async () => {
    expect(await suggested()).toEqual([{ command: "ari install", reason: "set up ari here: .ari/ is missing" }]);

    await installed();
    repo.write(".ari/config.json", "{");
    const [config] = await suggested();
    expect(config?.command).toBe("ari doctor");
    expect(config?.reason).toStartWith(".ari/config.json cannot be read: ");

    repo.write(".ari/config.json", "{}\n");
    repo.write(".ari/packs/broken.yaml", "name: [\n");
    const [pack] = await suggested();
    expect(pack?.command).toBe("ari doctor");
    expect(pack?.reason).toStartWith(".ari/packs/broken.yaml cannot be read: ");
  });

  test("follows the tasks: new, draft, ready, active, changed contract, blocked and no holder here", async () => {
    await installed();
    expect(await suggested()).toEqual([
      { command: "ari task --new <title>", reason: "no tasks yet: create one and write its contract" },
    ]);

    const { id: draft } = await ariJson<{ id: string }>(repo, ["task", "--new", "Draft it"]);
    expect((await suggested())[0]).toEqual({
      command: `ari task ${draft} --start`,
      reason: `complete .ari/tasks/${draft}.md first`,
    });
    rmSync(join(repo.root, `.ari/tasks/${draft}.md`));
    rmSync(join(repo.root, `.ari/tasks/${draft}.json`));

    const id = await readyTask("Add the feature");
    expect((await suggested())[0]).toEqual({ command: `ari task ${id} --start`, reason: `${id} is ready to start` });

    await expectOk(repo, ["task", id, "--start"]);
    expect((await suggested())[0]).toEqual({ command: "ari check", reason: `stage implement of ${id}, then ari done` });

    const contract = `.ari/tasks/${id}.md`;
    const frozen = repo.read(contract);
    repo.write(contract, frozen.replace('"src/**"', '"src/**","docs/**"'));
    expect((await suggested())[0]).toEqual({
      command: `ari approve ${id} --contract --reason <text>`,
      reason: `the contract changed since it was frozen: a person accepts it, or restore ${contract}`,
    });
    repo.write(contract, frozen);

    await expectOk(repo, ["task", id, "--block", "Which format?"]);
    expect((await suggested())[0]).toEqual({
      command: `ari approve ${id} --answer <text>`,
      reason: "a person answers: Which format?",
    });

    rmSync(join(repo.root, ".git/ari/active.json"));
    const [orphan] = await suggested();
    expect(orphan?.command).toBe("ari next");
    expect(orphan?.reason).toStartWith(`${id} is blocked but held nowhere here`);
  });

  test("names ari task for an unreadable contract and ari task <id> for a broken dependency", async () => {
    await installed();
    const id = await readyTask("Needs another");
    repo.write(`.ari/tasks/${id}.md`, contractText({ ...FIELDS, depends: ["missing-task"], title: "Needs another" }));
    const [broken] = await suggested();
    expect(broken?.command).toBe(`ari task ${id}`);
    expect(broken?.reason).toContain('depends names the unknown task "missing-task"');

    repo.write(".ari/tasks/aaa-unreadable.md", "not a contract\n");
    expect((await suggested())[0]?.command).toBe("ari task");
  });

  test("with a task active here, only that task's files are read", async () => {
    await installed();
    const id = await readyTask("Add the feature");
    await expectOk(repo, ["task", id, "--start"]);
    repo.write(".ari/tasks/zz-broken.md", "not a contract\n");
    repo.write(".ari/tasks/zz-huge.md", "x".repeat(FILE_CAP + 1));

    expect((await suggested())[0]).toEqual({ command: "ari check", reason: `stage implement of ${id}, then ari done` });
  });

  test("with no task here, past the task count or the byte caps, the state row goes and the setup rows stay", async () => {
    await installed();
    const contract = (index: number): string => `.ari/tasks/t-${String(index).padStart(3, "0")}.md`;
    for (let index = 0; index < MAX_TASKS; index++) repo.write(contract(index), "not a contract\n");
    rmSync(join(repo.root, "AGENTS.md"));
    expect(await commands()).toEqual(["ari task", "ari install"]);

    repo.write(contract(MAX_TASKS), "not a contract\n");
    expect(await commands()).toEqual(["ari install"]);

    rmSync(join(repo.root, ".ari/tasks"), { force: true, recursive: true });
    repo.write(contract(0), "x".repeat(FILE_CAP + 1));
    expect(await commands()).toEqual(["ari install"]);

    rmSync(join(repo.root, ".ari/tasks"), { force: true, recursive: true });
    for (let index = 0; index < FILES_PAST_TOTAL; index++) repo.write(contract(index), "x".repeat(NEAR_FILE_CAP));
    expect(await commands()).toEqual(["ari install"]);
  });
});

describe("the setup rows", () => {
  test("a missing or outdated AGENTS.md block names a bare ari install", async () => {
    await installed();
    rmSync(join(repo.root, "AGENTS.md"));
    expect((await suggested())[1]).toEqual({
      command: "ari install",
      reason: "the AGENTS.md block is missing; a bare run writes it",
    });

    repo.write("AGENTS.md", "<!-- ari:begin -->\nold text\n<!-- ari:end -->\n");
    expect((await suggested())[1]).toEqual({
      command: "ari install",
      reason: "the AGENTS.md block is outdated; a bare run refreshes it",
    });
  });

  test("an agent's settings directory without ari's hooks, or with outdated ones, names those agents", async () => {
    await installed();
    mkdirSync(join(repo.root, ".codex"));
    mkdirSync(join(repo.root, ".gemini"));
    expect((await suggested())[1]).toEqual({
      command: "ari install --agent codex,gemini --hooks",
      reason: "ari's hooks are missing for Codex CLI, Gemini CLI",
    });

    await expectOk(repo, ["install", "--agent", "codex,gemini", "--hooks"]);
    const codex = JSON.parse(repo.read(".codex/hooks.json")) as { hooks: Record<string, unknown> };
    delete codex.hooks.Stop;
    repo.write(".codex/hooks.json", JSON.stringify(codex));
    expect((await suggested())[1]).toEqual({
      command: "ari install --agent codex --hooks",
      reason: "ari's hooks are outdated for Codex CLI",
    });
  });

  test("Cursor and Copilot are not asked for while Claude Code's hooks run for them", async () => {
    await installed();
    await expectOk(repo, ["install", "--agent", "claude", "--hooks"]);
    mkdirSync(join(repo.root, ".cursor"));

    expect(await commands()).toEqual(["ari task --new <title>"]);
  });

  test("untrusted configured commands name ari approve --config", async () => {
    await installed();
    repo.write(".ari/config.json", JSON.stringify({ agents: { builder: { command: ["true", "{prompt}"] } } }));

    expect((await suggested({ env: { ARI_TRUST_CONFIG: "0" } }))[1]).toEqual({
      command: "ari approve --config",
      reason: "a person reviews the configured commands before ari runs them",
    });
    expect(await commands()).toEqual(["ari task --new <title>"]);
  });

  test("Claude Code's auto memory names ari install --agent claude --hooks when the project false decides, else ari doctor", async () => {
    await installed();
    repo.write(SETTINGS, claudeHooks());
    const home = join(repo.parent, "home");
    const install = {
      command: "ari install --agent claude --hooks",
      reason: "Claude Code's auto memory is on beside ari's memory",
    };

    expect((await suggested())[1]).toEqual(install);
    memorySetting(join(home, ".claude/settings.json"), true);
    expect((await suggested())[1]).toEqual(install);

    expect((await suggested({ env: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: "0" } }))[1]).toEqual({
      command: "ari doctor",
      reason: "Claude Code's auto memory is on: CLAUDE_CODE_DISABLE_AUTO_MEMORY=0 turns it on",
    });
    expect(await commands({ env: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" } })).toEqual(["ari task --new <title>"]);

    memorySetting(join(repo.root, ".claude/settings.local.json"), true);
    expect((await suggested())[1]).toEqual({
      command: "ari doctor",
      reason: "Claude Code's auto memory is on: .claude/settings.local.json sets autoMemoryEnabled to true",
    });
    rmSync(join(repo.root, ".claude/settings.local.json"));

    repo.write(SETTINGS, claudeHooks().replace('{\n  "hooks"', '{\n  "autoMemoryEnabled": true,\n  "hooks"'));
    expect((await suggested())[1]?.command).toBe("ari doctor");

    await expectOk(repo, ["install", "--agent", "claude", "--hooks"]);
    repo.write(SETTINGS, repo.read(SETTINGS).replace('"autoMemoryEnabled": true', '"autoMemoryEnabled": false'));
    expect(await commands()).toEqual(["ari task --new <title>"]);
  });

  test("outdated Claude hooks and a missing auto memory key give one ari install --agent claude --hooks line", async () => {
    await installed();
    const settings = JSON.parse(claudeHooks()) as { hooks: Record<string, unknown> };
    delete settings.hooks.Stop;
    repo.write(SETTINGS, JSON.stringify(settings));

    expect(await commands()).toEqual(["ari task --new <title>", "ari install --agent claude --hooks"]);
  });
});

describe("the suggestions as a whole", () => {
  test("legacy rows come first, then the state row, then setup rows, three at most", async () => {
    writeLegacy(repo, "project");
    await installed();
    rmSync(join(repo.root, "AGENTS.md"));
    mkdirSync(join(repo.root, ".gemini"), { recursive: true });

    expect(await commands()).toEqual(["ari uninstall --mcp --skills --yes", "ari task --new <title>", "ari install"]);
  });

  test("bare ari, ari --help and ari help print the same Suggested: lines, the same on every run", async () => {
    await installed();
    const outputs = await Promise.all([[], ["--help"], ["help"], ["--help"]].map((args) => ari(repo, args)));

    for (const output of outputs) {
      expect(output.exitCode).toBe(0);
      expect(output.stdout).toContain("Suggested:\n  ari task --new <title>");
      expect(output.stdout).toBe(outputs[0]?.stdout ?? "");
    }
    for (const suggestion of await suggested()) expect(suggestion.reason.length).toBeLessThanOrEqual(MAX_REASON);
  });

  test("a git that fails changes nothing, because the hook starts no process", async () => {
    await installed();
    const id = await readyTask("Add the feature");
    const broken = join(repo.parent, "broken-git");
    mkdirSync(broken);
    writeFileSync(join(broken, "git"), "#!/bin/sh\nexit 1\n");
    chmodSync(join(broken, "git"), EXECUTABLE_MODE);
    const expected = await suggested();

    expect(expected[0]?.command).toBe(`ari task ${id} --start`);
    expect(await suggested({ env: { PATH: `${broken}:/usr/bin:/bin` } })).toEqual(expected);
  });

  test("a linked worktree reads its own active task", async () => {
    await installed();
    const first = await readyTask("First task");
    const second = await readyTask("Second task");
    await expectOk(repo, ["task", first, "--start"]);
    const linked = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", linked, "HEAD");
    expect((await ari(repo, ["task", second, "--start"], { cwd: linked })).exitCode).toBe(0);

    expect((await suggested())[0]?.reason).toBe(`stage implement of ${first}, then ari done`);
    expect((await suggested({ cwd: linked }))[0]?.reason).toBe(`stage implement of ${second}, then ari done`);
  });
});
