import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { until } from "@r5n/cli-core/testing";
import { version } from "../../package.json";
import { sha256Hex } from "../../src/domain/hash";
import { SKILLS } from "../../src/services/skills/registry";
import { type AriResult, ari, expectOk, spawnAri, startedTask } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { installationPath, prepareInstallation } from "../helpers/installation";
import { alive, hasLine } from "../helpers/process";
import { regressionProbe } from "../helpers/tasks";
import { addEntries, configure, entry } from "../memory/helpers";

type Check = { name: string; status: "ok" | "warn" | "fail"; detail: string; hint: string | null };
type Report = {
  root: string | null;
  version: string;
  ok: boolean;
  summary: { ok: number; warn: number; fail: number };
  checks: Check[];
  skipped: { name: string; reason: string }[];
};

const SEALED = 0o000;
const READABLE = 0o644;
const READ_ONLY_DIRECTORY = 0o555;
const WRITABLE_DIRECTORY = 0o755;
const TWO_HOURS_SECONDS = 2 * 60 * 60;
const SETUP = ["install", "--init", "--agent", "claude,codex", "--yes"];

let repo: TestRepo;
let temporary: string;

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  await prepareInstallation(repo);
  temporary = join(repo.parent, "tmp");
  mkdirSync(temporary);
});

afterEach(() => {
  for (const file of [".claude/settings.json"]) {
    if (existsSync(join(repo.root, file))) chmodSync(join(repo.root, file), READABLE);
  }
  repo.dispose();
});

function environment(env: Record<string, string> = {}): Record<string, string> {
  return { PATH: installationPath(repo), TMPDIR: temporary, ...env };
}

async function run(args: readonly string[], env: Record<string, string> = {}, cwd?: string): Promise<AriResult> {
  return ari(repo, args, { cwd, env: environment(env) });
}

async function setUp(): Promise<void> {
  const result = await run(SETUP);
  if (result.exitCode !== 0) throw new Error(`ari install failed: ${result.stderr}${result.stdout}`);
}

async function doctor(env: Record<string, string> = {}, cwd?: string): Promise<{ result: AriResult; report: Report }> {
  const result = await run(["doctor", "--json"], env, cwd);
  if (result.stdout.length === 0) throw new Error(`ari doctor printed nothing: ${result.stderr}`);
  return { report: JSON.parse(result.stdout) as Report, result };
}

function found(report: Report, name: string): Check {
  const check = report.checks.find((candidate) => candidate.name === name);
  if (check === undefined) throw new Error(`No check named ${name} in ${report.checks.map((item) => item.name)}`);
  return check;
}

function snapshot(directory: string, skip: readonly string[] = []): Record<string, string> {
  const entries: Record<string, string> = {};
  const walk = (path: string): void => {
    for (const name of readdirSync(path)) {
      const full = join(path, name);
      if (skip.includes(full)) continue;
      const stats = statSync(full);
      if (stats.isDirectory()) walk(full);
      else entries[full] = `${sha256Hex(readFileSync(full))} ${stats.mtimeMs}`;
    }
  };
  walk(directory);
  return entries;
}

function age(path: string): void {
  const past = Date.now() / 1000 - TWO_HOURS_SECONDS;
  utimesSync(path, past, past);
}

describe("ari doctor in a healthy repository", () => {
  test("passes every check, names them all and exits 0", async () => {
    await setUp();
    const { report, result } = await doctor();

    expect(result.exitCode).toBe(0);
    expect(report).toMatchObject({ ok: true, root: repo.root, summary: { fail: 0, warn: 0 }, version });
    expect(report.checks.map((check) => check.name)).toEqual([
      "ari on PATH",
      "git on PATH",
      "configuration",
      "trust",
      "AGENTS.md block",
      "claude hooks",
      "codex hooks",
      "claude MCP server",
      "codex MCP server",
      "claude skill",
      "codex skill",
      "git hooks",
      "ari mcp serve",
      "receipts",
      "agent binaries",
      "active task",
      "tasks",
      "knowledge size",
      "sleep",
      "snapshots",
      "temporary files",
    ]);
    for (const check of report.checks) expect(Object.keys(check).sort()).toEqual(["detail", "hint", "name", "status"]);
    expect(report.checks.every((check) => check.status === "ok" && check.hint === null)).toBe(true);
    expect(found(report, "ari on PATH").detail).toContain(`Ariadne ${version}`);
    expect(found(report, "ari mcp serve").detail).toMatch(/answers, with \d+ tools/);
  });

  test("prints one line per check, with the fix under a warning or a failure", async () => {
    await setUp();
    rmSync(join(repo.root, ".git/hooks/pre-push"));
    const result = await run(["doctor"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("ok    claude hooks");
    expect(result.stdout).toMatch(/warn {2}git hooks +/);
    expect(result.stdout).toContain("      fix: ari hooks install --agent git");
    expect(result.stdout).toContain("0 failure(s)");
  });

  test("reads without writing: no file in the repository, its git directory or the home directory changes", async () => {
    await setUp();
    const skip = [join(repo.parent, "home", "Library")];
    const before = snapshot(repo.parent, skip);

    const { result } = await doctor();

    expect(result.exitCode).toBe(0);
    expect(snapshot(repo.parent, skip)).toEqual(before);
  });
});

describe("ari doctor outside a repository", () => {
  test("checks what makes sense and says what it skipped", async () => {
    const outside = join(repo.parent, "outside");
    mkdirSync(outside);
    expect((await run(["mcp", "install", "--agent", "codex", "--scope", "user"], {}, outside)).exitCode).toBe(0);

    const { report, result } = await doctor({}, outside);

    expect(result.exitCode).toBe(0);
    expect(report.root).toBeNull();
    expect(report.checks.map((check) => [check.name, check.status])).toEqual([
      ["ari on PATH", "ok"],
      ["git on PATH", "ok"],
      ["codex MCP server (user)", "ok"],
      ["ari mcp serve", "ok"],
      ["receipts", "ok"],
    ]);
    expect(report.skipped.map((skip) => skip.name)).toEqual([
      "configuration",
      "trust",
      "project integrations",
      "git hooks",
      "agent binaries",
      "tasks",
      "temporary files",
      "sleep and knowledge size",
      "snapshots",
    ]);
    expect(report.skipped.every((skip) => skip.reason === "not inside a git working tree")).toBe(true);
  });
});

describe("ari doctor reports", () => {
  test("a repository that ari is not set up in, exits 1 and names ari init", async () => {
    const { report, result } = await doctor();

    expect(result.exitCode).toBe(1);
    expect(found(report, "configuration")).toMatchObject({ hint: "ari init", status: "fail" });
    expect(report.skipped.map((skip) => skip.name)).toEqual([
      "trust",
      "agent binaries",
      "tasks",
      "sleep and knowledge size",
      "snapshots",
    ]);
  });

  test("an invalid configuration as a failure, and skips the checks that need it", async () => {
    await setUp();
    repo.write(".ari/config.json", "{");
    const { report, result } = await doctor();

    expect(result.exitCode).toBe(1);
    expect(found(report, "configuration")).toMatchObject({ status: "fail" });
    expect(found(report, "configuration").detail).toContain("not valid JSON");
    expect(found(report, "configuration").hint).toContain("then run 'ari doctor' again");
    expect(report.skipped.every((skip) => skip.reason === "the configuration is not valid")).toBe(true);
  });

  test("a trust record that is missing as a warning with 'ari trust', cleared by trusting, and not by the environment alone", async () => {
    await setUp();
    const command = (value: string): void =>
      repo.write(".ari/config.json", JSON.stringify({ agents: { fake: { command: [value, "{prompt}"] } } }));
    const untrusted = { ARI_TRUST_CONFIG: "0" };
    command("true");

    const before = await doctor(untrusted);
    expect(before.result.exitCode).toBe(0);
    expect(found(before.report, "trust")).toMatchObject({ hint: "ari trust", status: "warn" });

    expect((await run(["trust", "--yes"], untrusted)).exitCode).toBe(0);
    expect(found((await doctor(untrusted)).report, "trust").status).toBe("ok");

    command("false");
    const changed = found((await doctor(untrusted)).report, "trust");
    expect(changed).toMatchObject({ hint: "ari trust", status: "warn" });
    expect(changed.detail).toContain("changed since");
    expect(found((await doctor({ ARI_TRUST_CONFIG: "1" })).report, "trust").status).toBe("ok");
  });

  test.each<[string, () => Promise<void> | void, string, "warn" | "fail", string]>([
    [
      "hooks that differ from what ari installs",
      () => {
        const settings = JSON.parse(repo.read(".claude/settings.json"));
        delete settings.hooks.Stop;
        repo.write(".claude/settings.json", JSON.stringify(settings, null, 2));
      },
      "claude hooks",
      "warn",
      "ari hooks install --agent claude",
    ],
    [
      "a skill that was edited",
      () => repo.write(".claude/skills/ariadne/SKILL.md", `${repo.read(".claude/skills/ariadne/SKILL.md")}\nmine\n`),
      "claude skill",
      "warn",
      "ari skills install --agent claude",
    ],
    [
      "an MCP file that is not valid JSON",
      () => repo.write(".mcp.json", "{"),
      "claude MCP server",
      "fail",
      "then run 'ari doctor' again",
    ],
    [
      "a hooks file that cannot be read",
      () => chmodSync(join(repo.root, ".claude/settings.json"), SEALED),
      "claude hooks",
      "fail",
      "then run 'ari doctor' again",
    ],
    [
      "a missing pre-push hook",
      () => rmSync(join(repo.root, ".git/hooks/pre-push")),
      "git hooks",
      "warn",
      "ari hooks install --agent git",
    ],
    [
      "an AGENTS.md without the block",
      () => repo.write("AGENTS.md", "# mine\n"),
      "AGENTS.md block",
      "warn",
      "ari init",
    ],
    [
      "a set-up agent without its skill",
      async () => void (await expectOk(repo, ["skills", "uninstall", "--agent", "codex"])),
      "codex skill",
      "warn",
      "ari skills install --agent codex",
    ],
  ])("%s", async (_name, damage, check, status, hint) => {
    await setUp();
    await damage();
    const { report, result } = await doctor();

    expect(found(report, check)).toMatchObject({ status });
    expect(found(report, check).hint).toContain(hint);
    expect(result.exitCode).toBe(status === "fail" ? 1 : 0);
  });

  test("names each missing and each outdated skill, and the command that fixes them", async () => {
    await setUp();
    rmSync(join(repo.root, ".claude/skills/ariadne-review/SKILL.md"));
    rmSync(join(repo.root, ".claude/skills/ariadne-contract/SKILL.md"));
    repo.write(
      ".claude/skills/ariadne-memory/SKILL.md",
      `${repo.read(".claude/skills/ariadne-memory/SKILL.md")}\nedited\n`,
    );

    const { report, result } = await doctor();

    expect(found(report, "claude skill")).toMatchObject({
      detail: ".claude/skills: ariadne-contract, ariadne-review are missing; ariadne-memory is outdated",
      hint: "ari skills install --agent claude",
      status: "warn",
    });
    expect(found(report, "codex skill").status).toBe("ok");
    expect(found(report, "codex skill").detail).toBe(".agents/skills: 6 skills");
    expect(result.exitCode).toBe(0);
  });

  test("a skill that ari did not write is a failure that says to move it, even while another skill is outdated", async () => {
    await setUp();
    repo.write(".claude/skills/ariadne-review/SKILL.md", "---\nname: ariadne-review\ndescription: Mine\n---\nMine.\n");
    repo.write(
      ".claude/skills/ariadne-memory/SKILL.md",
      `${repo.read(".claude/skills/ariadne-memory/SKILL.md")}\nedited\n`,
    );

    const { report, result } = await doctor();

    expect(found(report, "claude skill")).toMatchObject({
      detail: ".claude/skills/ariadne-review/SKILL.md exists and ari did not write it",
      hint: "Move or remove that skill, then run 'ari skills install --agent claude' again",
      status: "fail",
    });
    expect(result.exitCode).toBe(1);
  });

  test("an installation with only the old ariadne skill reports the other five as missing, and install adds them", async () => {
    await setUp();
    for (const name of SKILLS.slice(1).map((skill) => skill.name)) {
      rmSync(join(repo.root, ".claude/skills", name), { recursive: true });
    }
    repo.write(
      ".claude/skills/ariadne/SKILL.md",
      repo.read(".claude/skills/ariadne/SKILL.md").replace("# Ariadne", "# Ariadne (older text)"),
    );

    const { report } = await doctor();

    expect(found(report, "claude skill")).toMatchObject({
      detail:
        ".claude/skills: ariadne-design, ariadne-contract, ariadne-implement, ariadne-review, ariadne-memory, ariadne-setup are missing; ariadne is outdated",
      status: "warn",
    });
    expect(found(report, "codex skill")).toMatchObject({ detail: ".agents/skills: 6 skills", status: "ok" });
    expect((await run(["install", "--agent", "claude", "--skills", "--yes"])).exitCode).toBe(0);
    expect(found((await doctor()).report, "claude skill")).toMatchObject({
      detail: ".claude/skills: 7 skills",
      status: "ok",
    });
  });

  test("an installation from before ariadne-setup warns for Claude Code only, until ari skills install runs again", async () => {
    await setUp();
    rmSync(join(repo.root, ".claude/skills/ariadne-setup"), { recursive: true });

    const { report, result } = await doctor();

    expect(found(report, "claude skill")).toMatchObject({
      detail: ".claude/skills: ariadne-setup is missing",
      hint: "ari skills install --agent claude",
      status: "warn",
    });
    expect(found(report, "codex skill")).toMatchObject({ detail: ".agents/skills: 6 skills", status: "ok" });
    expect(result.exitCode).toBe(0);
    expect((await run(["skills", "install", "--agent", "claude"])).exitCode).toBe(0);
    expect(found((await doctor()).report, "claude skill").status).toBe("ok");
  });

  test("a codex-only installation never reports ariadne-setup, which only Claude Code gets", async () => {
    expect((await run(["install", "--init", "--agent", "codex", "--yes"])).exitCode).toBe(0);

    const { report, result } = await doctor();

    expect(found(report, "codex skill")).toMatchObject({ detail: ".agents/skills: 6 skills", status: "ok" });
    expect(JSON.stringify(report)).not.toContain("ariadne-setup");
    expect(existsSync(join(repo.root, ".agents/skills/ariadne-setup"))).toBe(false);
    expect(existsSync(join(repo.root, ".claude/skills"))).toBe(false);
    expect(result.exitCode).toBe(0);
  });

  test("a repository with a configuration but no integration, and says to run ari install", async () => {
    const init = await run(["init"]);
    expect(init.exitCode).toBe(0);
    const { report } = await doctor();

    expect(found(report, "agents")).toMatchObject({ hint: "ari install", status: "warn" });
  });

  test("receipts: a damaged store and a receipt for entries that are gone warn, an edited file does not", async () => {
    await setUp();
    repo.write(".claude/settings.json", `${repo.read(".claude/settings.json")}\n`);
    const edited = found((await doctor()).report, "receipts");
    expect(edited.status).toBe("ok");
    expect(edited.detail).toContain("1 edited since install, which uninstall keeps");

    rmSync(join(repo.root, ".mcp.json"));
    const gone = found((await doctor()).report, "receipts");
    expect(gone).toMatchObject({ status: "warn" });
    expect(gone.detail).toContain("names ari entries that are no longer there");
    expect(gone.hint).toBe("ari mcp install --agent claude");

    writeFileSync(join(repo.root, ".git/ari/hooks.json"), "{");
    const damaged = found((await doctor()).report, "receipts");
    expect(damaged.status).toBe("warn");
    expect(damaged.hint).toContain(`rm '${join(repo.root, ".git/ari/hooks.json")}'`);
  });

  test("a configured agent whose binary is missing: a warning, or a failure when the routing uses it", async () => {
    await setUp();
    const agents = (routing: object): void =>
      repo.write(
        ".ari/config.json",
        JSON.stringify({ agents: { ghost: { command: ["no-such-agent-binary", "{prompt}"] } }, ...routing }),
      );
    agents({});
    const unused = await doctor();
    expect(unused.result.exitCode).toBe(0);
    expect(found(unused.report, "agent ghost")).toMatchObject({ status: "warn" });
    expect(found(unused.report, "agent ghost").hint).toContain("ari agents detect");

    agents({ routing: { default: "ghost" } });
    const routed = await doctor();
    expect(routed.result.exitCode).toBe(1);
    expect(found(routed.report, "agent ghost").status).toBe("fail");
  });

  test.each<[string, () => Promise<void> | void, string, "warn" | "fail"]>([
    [
      "a pointer to a task that does not exist",
      () => repo.write(".git/ari/active.json", '{"since":"2026-11-29T10:00:00.000Z","task":"ghost"}'),
      "active task",
      "warn",
    ],
    [
      "a pointer to a task that is only a draft",
      async () => {
        const created = JSON.parse((await expectOk(repo, ["new", "Draft it", "--json"])).stdout);
        repo.write(".git/ari/active.json", `{"since":"2026-11-29T10:00:00.000Z","task":"${created.id}"}`);
      },
      "active task",
      "warn",
    ],
    ["a pointer that cannot be parsed", () => repo.write(".git/ari/active.json", "{"), "active task", "fail"],
    [
      "a contract that cannot be read",
      async () => {
        const created = JSON.parse((await expectOk(repo, ["new", "Break it", "--json"])).stdout);
        repo.write(created.contractPath, "no front matter at all\n");
      },
      "task break-it",
      "fail",
    ],
  ])("%s", async (_name, damage, check, status) => {
    await setUp();
    await damage();
    const { report, result } = await doctor();

    expect(found(report, check)).toMatchObject({ status });
    expect(found(report, check).hint).not.toBeNull();
    expect(result.exitCode).toBe(status === "fail" ? 1 : 0);
  });

  test("an over-budget memory and a pending sleep, both with 'ari sleep'", async () => {
    await setUp();
    configure(repo, { maxBytes: 30, maxEntryBytes: 30 });
    addEntries(
      repo,
      entry({ id: "fact-a", text: "Bun installs are fast." }),
      entry({ id: "fact-b", text: "Bun installs are quick." }),
    );
    const { report, result } = await doctor();

    expect(result.exitCode).toBe(0);
    expect(found(report, "knowledge size")).toMatchObject({ hint: "ari sleep", status: "warn" });
    expect(found(report, "sleep")).toMatchObject({ hint: "ari sleep", status: "warn" });
  });
});

describe("ari doctor and the snapshots", () => {
  const SNAPSHOT_DIRECTORY = ".git/ari/snapshots";
  const BROKEN = "20200101T000000000Z";

  function rootUser(): boolean {
    return process.getuid?.() === 0;
  }

  async function savedSnapshot(): Promise<string> {
    await expectOk(repo, ["init"]);
    const id = await startedTask(repo, {
      checks: { works: { run: "true" } },
      criteria: [{ checks: ["works"], id: "AC-1", text: "Works" }],
      pack: "sdlc",
      scope: ["src/**"],
      title: "Design it",
    });
    repo.write(`.ari/designs/${id}.md`, "# Design\n");
    const saved = JSON.parse((await run(["snapshot", "--json"])).stdout) as { id: string };
    return saved.id;
  }

  test("count the entries of a repository whose history is intact", async () => {
    await savedSnapshot();
    const { report } = await doctor();

    expect(found(report, "snapshots")).toMatchObject({
      detail: "1 entry for 1 task, all intact; the directory can be written",
      hint: null,
      status: "ok",
    });
  });

  test("warn about an entry that cannot be read, naming the command that removes it", async () => {
    await savedSnapshot();
    repo.write(`${SNAPSHOT_DIRECTORY}/${BROKEN}.json`, "{ not json");
    const { report, result } = await doctor();

    expect(result.exitCode).toBe(0);
    expect(found(report, "snapshots")).toMatchObject({ status: "warn" });
    expect(found(report, "snapshots").hint).toMatch(new RegExp(`^rm '.*/${SNAPSHOT_DIRECTORY}/${BROKEN}\\.json'$`));
    expect(found(report, "snapshots").detail).toContain(`${BROKEN} cannot be read`);
  });

  test("warn about an entry whose text no longer matches its hash", async () => {
    const id = await savedSnapshot();
    const path = join(repo.root, SNAPSHOT_DIRECTORY, `${id}.json`);
    const entry = JSON.parse(readFileSync(path, "utf8")) as { artifacts: { file: { content: string } }[] };
    for (const artifact of entry.artifacts) artifact.file.content = "# Edited\n";
    writeFileSync(path, JSON.stringify(entry));
    const { report } = await doctor();

    expect(found(report, "snapshots")).toMatchObject({ status: "warn" });
    expect(found(report, "snapshots").hint).toContain(`${id}.json'`);
    expect(found(report, "snapshots").detail).toContain(`${id} is not intact`);
  });

  test.skipIf(rootUser())("warn about a directory that cannot be written, and create nothing to find out", async () => {
    await savedSnapshot();
    const directory = join(repo.root, SNAPSHOT_DIRECTORY);
    chmodSync(directory, READ_ONLY_DIRECTORY);
    try {
      const { report, result } = await doctor();

      expect(result.exitCode).toBe(0);
      expect(found(report, "snapshots")).toMatchObject({ status: "warn" });
      expect(found(report, "snapshots").hint).toMatch(/^chmod u\+w '.*\/snapshots'$/);
      expect(readdirSync(directory)).toHaveLength(1);
    } finally {
      chmodSync(directory, WRITABLE_DIRECTORY);
    }
  });
});

describe("ari doctor and the files an interrupted run leaves behind", () => {
  function killed(started: string): void {
    const [pid = ""] = readFileSync(started, "utf8").trim().split(" ");
    process.kill(-Number(pid), "SIGKILL");
  }

  function spawnDone(): Bun.Subprocess {
    return spawnAri(repo, ["done"], { detached: true, env: environment() });
  }

  test("reports an old temporary base worktree of this repository, and deletes nothing", async () => {
    repo.write("src/app.txt", "v1\n");
    await expectOk(repo, ["init"]);
    await repo.commitAll("base");
    const started = join(repo.parent, "started");
    const probe = `case "$PWD" in *ari-base-*) echo "$$ $PWD" > '${started}'; sleep 60;; esac; exit 1`;
    await startedTask(repo, regressionProbe("Leave a worktree behind", probe));
    await expectOk(repo, ["done"]);
    const done = spawnDone();
    await until(() => hasLine(started), "the started line");
    const [pid = "", directory = ""] = readFileSync(started, "utf8").trim().split(" ");
    done.kill("SIGKILL");
    await done.exited;
    killed(started);
    await until(() => !alive(Number(pid)), "the check to exit");
    expect(existsSync(directory)).toBe(true);

    expect(found((await doctor()).report, "temporary files").status).toBe("ok");
    age(directory);
    const { report, result } = await doctor();

    expect(result.exitCode).toBe(0);
    const leftovers = found(report, "temporary files");
    expect(leftovers.status).toBe("warn");
    expect(leftovers.detail).toContain(directory);
    expect(leftovers.hint).toContain(`git worktree remove --force '${directory}'`);
    expect(existsSync(directory)).toBe(true);
  });

  test.each([
    ["absolute", "false"],
    ["relative", "true"],
  ])("reports the copy of a killed review with %s worktree links, and its hint removes it", async (_, relative) => {
    const started = join(repo.parent, "started");
    const reviewer = `echo "$$ $PWD" > '${started}'; sleep 60`;
    repo.write("src/app.txt", "v1\n");
    await expectOk(repo, ["init"]);
    const config = JSON.parse(repo.read(".ari/config.json"));
    const judge = { command: ["sh", "-c", reviewer, "{prompt}"], roles: ["review"] };
    repo.write(".ari/config.json", JSON.stringify({ ...config, agents: { judge } }));
    await repo.commitAll("base");
    await repo.git("config", "worktree.useRelativePaths", relative);
    await startedTask(repo, {
      checks: { works: { run: "true" } },
      criteria: [{ checks: ["works"], id: "AC-1", text: "The change works" }],
      scope: ["src/**"],
      title: "Leave a review copy behind",
    });
    const review = spawnAri(repo, ["review", "--agent", "judge"], { detached: true, env: environment() });
    await until(() => hasLine(started), "the started line");
    const [pid = "", directory = ""] = readFileSync(started, "utf8").trim().split(" ");
    review.kill("SIGKILL");
    await review.exited;
    killed(started);
    await until(() => !alive(Number(pid)), "the reviewer to exit");

    age(directory);
    const leftovers = found((await doctor()).report, "temporary files");

    expect(leftovers.status).toBe("warn");
    expect(leftovers.detail).toContain(`${directory} (base worktree`);
    expect(leftovers.hint).toBe(`rm -r '${directory}' && git worktree prune`);
    const cleaned = Bun.spawnSync(["sh", "-c", leftovers.hint ?? ""], { cwd: repo.root, env: repo.env });
    expect(cleaned.exitCode).toBe(0);
    expect(existsSync(directory)).toBe(false);
    expect(await repo.git("worktree", "list", "--porcelain")).not.toContain("ari-base-");
  });

  test("reports an old temporary index of this repository, and ignores another repository's", async () => {
    repo.write("src/app.txt", "v1\n");
    await expectOk(repo, ["init"]);
    await repo.commitAll("base");
    const started = join(repo.parent, "started");
    await startedTask(repo, {
      checks: { works: { run: "true" } },
      criteria: [{ checks: ["works"], id: "AC-1", text: "The change works" }],
      scope: ["src/**"],
      title: "Leave an index behind",
    });
    repo.write(".git/info/attributes", "src/app.txt filter=slow\n");
    await repo.git(
      "config",
      "filter.slow.clean",
      `echo "$$" > '${started}'; while test -e '${started}'; do sleep 0.1; done`,
    );
    const done = spawnDone();
    await until(() => hasLine(started), "the started line");
    const indexes = (): string[] => readdirSync(temporary).filter((name) => name.startsWith("ari-index-"));
    expect(indexes()).toHaveLength(1);
    process.kill(-done.pid, "SIGKILL");
    await done.exited;
    await until(() => !alive(Number(readFileSync(started, "utf8").trim())), "the filter to exit");
    const [index = ""] = indexes().map((name) => join(temporary, name));
    mkdirSync(join(temporary, "ari-index-000000000000-elsewhere"));
    age(join(temporary, "ari-index-000000000000-elsewhere"));

    expect(found((await doctor()).report, "temporary files").status).toBe("ok");
    age(index);
    const { report } = await doctor();

    const leftovers = found(report, "temporary files");
    expect(leftovers.status).toBe("warn");
    expect(leftovers.detail).toContain(index);
    expect(leftovers.detail).not.toContain("elsewhere");
    expect(leftovers.hint).toBe(`rm -r '${index}'`);
    expect(existsSync(index)).toBe(true);
  });
});
