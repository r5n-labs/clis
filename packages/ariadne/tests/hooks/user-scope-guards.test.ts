import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluateHook } from "../../src/services/hooks/policy";
import { hookAdapter } from "../../src/services/hooks/registry";
import { ari, startedTask } from "../helpers/cli";
import { createRepo, seededRepo, type TestRepo } from "../helpers/git-repo";
import type { ContractFields } from "../helpers/tasks";
import { homeFiles, userInstallJson, userRun, userRunJson, userScope } from "../helpers/user-scope";

type Failure = { error: { _tag: string; message: string; hint: string } };

const CLAUDE = hookAdapter("claude");
const PERSONAL_REASON =
  "'ari install --scope user' and 'ari uninstall --scope user' change files in the person's home directory, and apply only from a person's terminal; ask a person to run them, and use --dry-run to see the plan";
const OWN_FILES = "is ari's own file in your home directory (~/.ari)";
const BRACE_BUDGET_MS = 5000;
const FIELDS: ContractFields = {
  checks: { feature: { run: "test -f src/feature.txt" } },
  criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
  scope: ["src/**"],
  title: "Add the feature",
};
const NAMES = ["ari", "ariadne"];
const PERSONAL = [
  "{ari} install --scope user",
  "{ari} install --scope=user --yes",
  "{ari} --json install --agent claude --scope user --yes",
  "{ari} install --scope user -dy",
  "{ari} uninstall --scope user --yes",
  "{ari} uninstall --skills --scope=user --yes --json",
  "bunx @r5n/{ari} install --scope user --yes",
  "/usr/local/bin/{ari} uninstall --scope user --yes",
  'bash -lc "cd /tmp && {ari} uninstall --scope user --yes"',
];
const PREVIEWS = [
  "{ari} install --scope user --dry-run",
  "{ari} install --scope user -d --json",
  "{ari} install --scope user --check",
  "{ari} uninstall --scope user --dry-run",
  "{ari} uninstall --scope=user -d",
  "{ari} install",
  "{ari} install --scope project --yes",
];
const GUARDED = [
  "rm -rf ~/.ari",
  "rm -rf $HOME/.ari",
  "rm -rf $\u007BHOME}/.ari",
  "rm -rf {home}/.ari",
  "rm -rf ~",
  "rm -rf {home}",
  "echo x > ~/.ari/notices.json",
  "echo x >> {home}/.ari/trust/abc.json",
  "mkdir ~/.ari/x",
  "touch {home}/.ari/receipts/x.json",
  "rm $HOME/.ari/user-install.json",
  "mv ~/.ari /tmp/elsewhere",
  "cp notes.txt ~/.ari/trust/abc.json",
  "bash -lc 'rm -rf ~/.ari'",
  "cd ~/.ari && rm -f user-install.json",
  "bash -lc 'cd ~/.ari && rm -f user-install.json'",
  'eval "rm -rf ~/.ari"',
  "x=$(rm -rf ~/.ari)",
  "rm -rf ~/.ari/*",
  "rm ~/.ari/trust/*.json",
  "rm -rf {home}/.ari/*",
  "rm -rf ~/.a*",
  "rm -rf ~/.[a]ri",
  "rm -rf ~/.{ari,cache}",
  "rm -rf ~/{.ari,.cache}",
  "rm -rf $HOME/{.ari,.cache}",
  "rm -rf ~/{.ari/trust,foo}",
  "rm -rf {{home}/.ari,/tmp/y}",
  "rm -rf ~/.ar{h..j}",
  'out="$(rm -rf ~/.ari 2>&1)"',
  'echo "$(rm -rf ~/.ari)"',
  "echo `rm -rf ~/.ari`",
  "cp -r /tmp/x/.ari ~",
  "cp -r /tmp/x/.ari $HOME/",
  "cd ~ && cp -r /tmp/x/.ari .",
  "cp -t ~/.ari/trust x.json",
  "mv --target-directory=~/.ari x",
  "mv -t {home}/.ari x",
  "rm -rf /*",
  'echo "HOME=$HOME"; rm -rf ~/.ari',
];
const OTHERS = [
  "ls ~/.ari 2>/dev/null",
  "cat ~/.ari/notices.json",
  "cat ~/.ari/notices.json > out.txt",
  "cp ~/.ari/notices.json out.txt",
  "mv report.txt ~",
  "echo x > ~/notes.txt",
  "find ~ -name x",
  "rm ~/*.log",
  "rm -f $HOME/$FILE",
  "grep -rn 'rm -rf ~/.ari' .",
  "echo 'a > ~/.ari/x'",
  "cat > notes.md <<'EOF'\nrm -rf ~/.ari\nEOF",
  "export HOME=/tmp/scratch; echo x > $HOME/.ari/notices.json",
  "rm -rf ~/.cache",
  "rm -rf ~/{.cache,.npm}",
  "cp notes.txt ~",
  "cp -t /tmp/elsewhere ~/.ari/notices.json",
  "touch -r ~/.ari/notices.json out.txt",
  "bash -c 'export HOME=/tmp/scratch; rm -rf ~/.ari'",
  "HOME=/tmp/scratch bash -c 'echo x > ~/.ari/notices.json'",
  'git commit -m "docs: ari uninstall --scope user needs a terminal"',
  'grep -rn "ari install --scope user" docs',
];

const saved = process.env.HOME;
let base: string;
let home: string;
let outside: string;
let shared: TestRepo;

beforeAll(async () => {
  shared = await seededRepo({ "src/app.ts": "a\n" });
  await startedTask(shared, FIELDS);
});

afterAll(() => {
  shared.dispose();
  process.env.HOME = saved;
});

function fixture(): void {
  base = realpathSync(mkdtempSync(join(tmpdir(), "ari-home-guard-")));
  home = join(base, "home");
  outside = join(base, "outside");
  mkdirSync(join(home, ".ari", "trust"), { recursive: true });
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(home, ".ari", "notices.json"), "{}\n");
  process.env.HOME = home;
}

afterEach(() => {
  process.env.HOME = saved;
  if (base !== undefined) rmSync(base, { force: true, recursive: true });
});

async function shell(command: string, cwd: string): Promise<{ kind: string; reason?: string }> {
  const outcome = await evaluateHook({ command, cwd, event: "before-shell", paths: [], tool: null }, CLAUDE);
  return outcome.decision as { kind: string; reason?: string };
}

async function edit(path: string, cwd: string): Promise<{ kind: string; reason?: string }> {
  const outcome = await evaluateHook({ command: null, cwd, event: "before-edit", paths: [path], tool: null }, CLAUDE);
  return outcome.decision as { kind: string; reason?: string };
}

function named(template: string): string[] {
  return NAMES.map((name) => template.replaceAll("{ari}", name));
}

describe("the before-shell hook keeps the user-scope commands with a person's terminal", () => {
  test.each(PERSONAL.flatMap(named))("denies %s outside every repository", async (command) => {
    fixture();
    expect(await shell(command, outside)).toEqual({ kind: "deny", reason: PERSONAL_REASON });
  });

  test.each(PERSONAL.flatMap(named))("denies %s in a governed repository with the same reason", async (command) => {
    fixture();
    expect(await shell(command, shared.root)).toEqual({ kind: "deny", reason: PERSONAL_REASON });
  });

  test("reads a user-scope command inside a quoted substitution", async () => {
    fixture();
    expect(await shell('echo "$(ari install --scope user --yes)"', outside)).toEqual({
      kind: "deny",
      reason: PERSONAL_REASON,
    });
  });

  test.each(PREVIEWS.flatMap(named))("allows %s outside every repository", async (command) => {
    fixture();
    expect((await shell(command, outside)).kind).toBe("allow");
  });

  test("keeps the uninstall reason for a user-scope preview in a governed repository", async () => {
    fixture();
    const decision = await shell("ari uninstall --scope user --dry-run", shared.root);
    expect(decision.kind).toBe("deny");
    expect(decision.reason).toContain("remove the hooks that guard this repository");
  });
});

describe("the hooks guard ari's own files in the home directory", () => {
  test.each(GUARDED)("denies %s outside every repository", async (template) => {
    fixture();
    const decision = await shell(template.replaceAll("{home}", home), outside);
    expect(decision.kind).toBe("deny");
    expect(decision.reason).toContain(OWN_FILES);
  });

  test.each(GUARDED)("denies %s in a governed repository", async (template) => {
    fixture();
    const decision = await shell(template.replaceAll("{home}", home), shared.root);
    expect(decision.kind).toBe("deny");
    expect(decision.reason).toContain(OWN_FILES);
  });

  test.each(OTHERS)("allows %s outside every repository", async (command) => {
    fixture();
    expect((await shell(command, outside)).kind).toBe("allow");
  });

  test("the editor tool may not write under ~/.ari, also outside every repository", async () => {
    fixture();
    const denied = await edit(join(home, ".ari", "notices.json"), outside);
    const deeper = await edit(join(home, ".ari", "trust", "abc.json"), shared.root);
    const elsewhere = await edit(join(home, "notes.txt"), outside);

    expect(denied).toEqual({
      kind: "deny",
      reason: `${join(home, ".ari", "notices.json")} is ari's own file in your home directory (~/.ari); ari's commands change it, an agent does not`,
    });
    expect(deeper.kind).toBe("deny");
    expect(elsewhere.kind).toBe("allow");
  });

  test("follows ~/.ari through a symbolic link, and guards the link itself", async () => {
    fixture();
    const state = join(base, "dotfiles", "ari");
    mkdirSync(join(base, "dotfiles"), { recursive: true });
    rmSync(join(home, ".ari"), { force: true, recursive: true });
    mkdirSync(state, { recursive: true });
    symlinkSync(state, join(home, ".ari"));

    const throughLink = await edit(join(home, ".ari", "notices.json"), outside);
    const atTarget = await edit(join(state, "notices.json"), outside);
    const unlink = await shell(`rm ${join(home, ".ari")}`, outside);
    const move = await shell(`mv ${join(home, ".ari")} ${join(base, "moved")}`, outside);

    expect([throughLink.kind, atTarget.kind, unlink.kind, move.kind]).toEqual(["deny", "deny", "deny", "deny"]);
  });

  test("guards a file inside ~/.ari that links elsewhere", async () => {
    fixture();
    const target = join(base, "dotfiles", "notices.json");
    mkdirSync(join(base, "dotfiles"), { recursive: true });
    writeFileSync(target, "{}\n");
    rmSync(join(home, ".ari", "notices.json"));
    symlinkSync(target, join(home, ".ari", "notices.json"));

    expect((await edit(join(home, ".ari", "notices.json"), outside)).kind).toBe("deny");
    expect((await shell("echo x > ~/.ari/notices.json", outside)).kind).toBe("deny");
  });

  test("answers at once for a word with many brace groups", async () => {
    fixture();
    const groups = "{a,b}".repeat(30);
    const started = performance.now();
    const decision = await shell(`rm -rf /tmp/${groups} ~/.ari`, outside);
    expect(decision.kind).toBe("deny");
    expect(performance.now() - started).toBeLessThan(BRACE_BUDGET_MS);
  });

  test("guards a home whose path holds a space", async () => {
    fixture();
    const spaced = join(base, "my home");
    mkdirSync(join(spaced, ".ari"), { recursive: true });
    process.env.HOME = spaced;

    const tilde = await shell("rm -rf ~/.ari", outside);
    const quoted = await shell('echo x > "$HOME/.ari/notices.json"', outside);
    const other = await shell("rm -rf ~/.cache", outside);

    expect([tilde.kind, quoted.kind, other.kind]).toEqual(["deny", "deny", "allow"]);
    expect(tilde.reason).toContain(OWN_FILES);
  });

  test("the hook command denies a write under ~/.ari from its own HOME", async () => {
    fixture();
    const payload = { cwd: outside, tool_input: { file_path: join(home, ".ari", "notices.json") }, tool_name: "Write" };
    const result = await ari(shared, ["hook", "claude", "before-edit"], {
      cwd: outside,
      env: { HOME: home },
      stdin: JSON.stringify(payload),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("deny");
    expect(result.stdout).toContain(OWN_FILES);
  });
});

describe("a home directory that is itself an ari repository", () => {
  let repo: TestRepo;
  let task: string;

  beforeAll(async () => {
    repo = await seededRepo({ "src/app.ts": "a\n" });
    task = await startedTask(repo, FIELDS);
  });

  afterAll(() => {
    repo.dispose();
  });

  test("leaves the task's design to the project's rules and guards ari's records", async () => {
    process.env.HOME = repo.root;
    const design = await edit(join(repo.root, ".ari", "designs", `${task}.md`), repo.root);
    const shellDesign = await shell(`echo x > ${join(repo.root, ".ari", "designs", `${task}.md`)}`, repo.root);
    const tildeDesign = await shell(`echo x > ~/.ari/designs/${task}.md`, repo.root);
    const record = await edit(join(repo.root, ".ari", "tasks", `${task}.json`), repo.root);
    const config = await shell("echo {} > ~/.ari/config.json", repo.root);
    const contracts = await shell("rm ~/.ari/tasks/old*.md", repo.root);
    const records = await shell("rm ~/.ari/tasks/*", repo.root);

    expect(design.kind).toBe("allow");
    expect(shellDesign.kind).toBe("allow");
    expect(tildeDesign.reason ?? "").not.toContain(OWN_FILES);
    expect(record.reason).toContain(OWN_FILES);
    expect(config.reason).toContain(OWN_FILES);
    expect(contracts.reason ?? "").not.toContain(OWN_FILES);
    expect(records.reason).toContain(OWN_FILES);
  });
});

describe("ari uninstall --scope user needs a terminal", () => {
  let repo: TestRepo;

  beforeAll(async () => {
    repo = await createRepo({ initialise: false });
  });

  afterAll(() => {
    repo.dispose();
  });

  test("refuses without a terminal, before any home file changes, and previews anywhere", async () => {
    const scope = userScope(repo);
    const installed = await userInstallJson(repo, scope, ["--yes"], { terminal: true });
    expect(installed.result.exitCode).toBe(0);
    const before = homeFiles(scope.home);

    const json = await userRunJson<Failure>(repo, scope, ["uninstall", "--scope", "user", "--yes"]);
    const text = await userRun(repo, scope, ["uninstall", "--scope=user", "--hooks", "--yes"]);
    const preview = await userRunJson<{ dryRun: boolean }>(repo, scope, ["uninstall", "--scope", "user", "--dry-run"]);
    const inside = await userRunJson<Failure>(repo, scope, ["uninstall", "--scope", "user", "--yes"], {
      env: { ARI_RUN: "run-1" },
    });
    const git = await userRunJson<Failure>(repo, scope, ["uninstall", "--scope", "user", "--git-hooks", "--yes"]);

    expect(json.result.exitCode).toBe(1);
    expect(json.report.error._tag).toBe("UserScopeNeedsTerminal");
    expect(json.report.error.hint).toBe(
      "Run 'ari uninstall --scope user' in a terminal; add --dry-run to see the plan without removing",
    );
    expect(json.report.error.message).toBe(
      "'ari uninstall --scope user' changes files in your home directory, so it removes only from a terminal: stdin and stdout must both be terminals",
    );
    expect(text.exitCode).toBe(1);
    expect(`${text.stdout}${text.stderr}`).toContain("so it removes only from a terminal");
    expect([preview.result.exitCode, preview.report.dryRun]).toEqual([0, true]);
    expect(inside.report.error._tag).toBe("InsideRun");
    expect(git.result.exitCode).toBe(2);
    expect(homeFiles(scope.home)).toEqual(before);

    const removed = await userRunJson<{ ok: boolean }>(repo, scope, ["uninstall", "--scope", "user", "--yes"], {
      terminal: true,
    });
    expect([removed.result.exitCode, removed.report.ok]).toEqual([0, true]);
    expect(homeFiles(scope.home)).not.toEqual(before);
  });
});
