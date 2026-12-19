import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { evaluateHook } from "../../src/services/hooks/policy";
import { hookAdapter } from "../../src/services/hooks/registry";
import { ari, ariJson, expectOk, startedTask } from "../helpers/cli";
import { createRepo, perTestRepo, seededRepo, type TestRepo } from "../helpers/git-repo";
import { AGENTS_BLOCK, SESSION_RULES } from "../helpers/session-text";
import type { ContractFields } from "../helpers/tasks";

const CLAUDE = hookAdapter("claude");
const TASK = "add-the-feature";
const CONTRACT = `.ari/tasks/${TASK}.md`;
const ACCEPT = `accept the change ('ari approve ${TASK} --contract --reason <text>')`;
const FIELDS: ContractFields = {
  checks: { feature: { run: "test -f src/feature.txt" } },
  criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
  scope: ["src/**"],
  title: "Add the feature",
};
const NAMES = ["ari", "ariadne"];
const DENIED = [
  `{ari} approve ${TASK}`,
  `{ari} approve ${TASK} --answer "Plain text"`,
  `{ari} approve ${TASK} --contract --reason "Widen it"`,
  "{ari} approve --config",
  "{ari} approve --config --yes",
  "{ari} approve --config --revoke",
  "{ari} --json approve --config",
  "{ari} memory --restore 20261202T101530123Z",
  "{ari} memory --restore=20261202T101530123Z",
  "{ari} memory --restore 20261202T101530123Z --dry-run",
  "{ari} memory 20261202T101530123Z --restore",
  "{ari} --json memory --restore 20261202T101530123Z",
  "{ari} trust",
  "{ari} trust --yes",
  `{ari} amend ${TASK} --reason "Widen it"`,
  `{ari} resolve ${TASK} --answer "Plain text"`,
  "{ari} hooks uninstall --agent claude",
  "{ari} snapshot restore 20261202T101530123Z",
  "{ari} --json snapshot restore 20261202T101530123Z",
  "{ari} install --signing",
  "{ari} install --signing --dry-run",
  "{ari} install --signing=true",
  "{ari} --json install --signing",
  "{ari} --signing install",
  "{ari} install --agent claude --hooks --signing",
  "{ari} install --pack tdd --git-hooks --signing --json",
];
const ALLOWED = [
  "{ari} task",
  `{ari} task ${TASK} --block "Which format?"`,
  "{ari} memory",
  "{ari} memory --search",
  "{ari} memory --search restore snapshot",
  "{ari} memory --snapshot",
  "{ari} memory --snapshots 20261202T101530123Z",
  "{ari} memory builds-use-bun --archive",
  "{ari} memory builds-use-bun --unarchive",
  "{ari} memory --sleep",
  "{ari} memory --sleep --undo",
  "{ari} memory --sleep --apply proposal.json",
  "{ari} verify --replay",
  '{ari} note "Restore the old loader"',
  "{ari} context",
  "{ari} install",
  "{ari} install --yes",
  "{ari} install --agent claude --hooks",
  "{ari} install --git-hooks",
  "{ari} install --pack tdd",
  "{ari} install --dry-run --json",
  "{ari} install --agent claude,codex --yes --check",
  "{ari} install --task-agent claude --review-agent codex --review-model signing",
  "{ari} doctor",
];
const SIGNING_REASON =
  "'ari install --signing' chooses whose signatures CI trusts; ask a person to run it, and pass text that contains these words in a file, as in 'git commit -F <file>'";

let shared: TestRepo;

beforeAll(async () => {
  shared = await seededRepo({ "src/app.ts": "a\n" });
  await startedTask(shared, FIELDS);
});

afterAll(() => {
  shared.dispose();
});

async function decision(command: string): Promise<string> {
  const outcome = await evaluateHook(
    { command, cwd: shared.root, event: "before-shell", paths: [], tool: null },
    CLAUDE,
  );
  return outcome.decision.kind;
}

function named(template: string): string[] {
  return NAMES.map((name) => template.replace("{ari}", name));
}

describe("the before-shell hook keeps people-only actions with people", () => {
  test.each(DENIED.flatMap(named))("denies %s", async (command) => {
    expect(await decision(command)).toBe("deny");
  });

  test.each(ALLOWED.flatMap(named))("allows %s", async (command) => {
    expect(await decision(command)).toBe("allow");
  });

  test("names the reason for ari memory --restore", async () => {
    const outcome = await evaluateHook(
      {
        command: "ari memory --restore 20261202T101530123Z",
        cwd: shared.root,
        event: "before-shell",
        paths: [],
        tool: null,
      },
      CLAUDE,
    );
    expect(outcome.decision).toEqual({
      kind: "deny",
      reason:
        "'ari memory --restore' writes a snapshot's designs back over what a person may have approved; ask a person to run it",
    });
  });

  test.each([
    "ari install --signing",
    "ariadne install --dry-run --signing",
    "bunx @r5n/ariadne install --signing",
    "/usr/local/bin/ari install --signing",
    'bash -lc "cd src && ari install --signing"',
    'git commit -m "docs: describe ari install --signing"',
  ])("names a person, and a file for text with these words, for %s", async (command) => {
    const outcome = await evaluateHook(
      { command, cwd: shared.root, event: "before-shell", paths: [], tool: null },
      CLAUDE,
    );
    expect(outcome.decision).toEqual({ kind: "deny", reason: SIGNING_REASON });
  });
});

describe("the texts that agents read", () => {
  const repo = perTestRepo(() => seededRepo({ "src/app.ts": "a\n" }, { initialise: false }));

  test("the session-start rules and the managed block equal the design's texts", async () => {
    await expectOk(repo, ["install"]);
    expect(repo.read("AGENTS.md")).toBe(`${AGENTS_BLOCK}\n`);

    const started = await ari(repo, ["hook", "claude", "session-start"], {
      stdin: JSON.stringify({ cwd: repo.root, source: "startup" }),
    });
    const rules = started.stdout.slice(started.stdout.indexOf("Rules:"), started.stdout.indexOf("\nMemory:"));
    expect(rules).toBe(SESSION_RULES.join("\n"));
  });

  test("scope denial, contract drift, ari check and ari done ask a person to accept a changed contract", async () => {
    await expectOk(repo, ["install"]);
    await repo.commitAll("install");
    await startedTask(repo, FIELDS);

    const edit = await ari(repo, ["hook", "claude", "before-edit"], {
      stdin: JSON.stringify({
        cwd: repo.root,
        hook_event_name: "PreToolUse",
        tool_input: { file_path: `${repo.root}/docs/notes.md` },
        tool_name: "Write",
      }),
    });
    expect(edit.stdout).toContain(ACCEPT);

    repo.write(CONTRACT, repo.read(CONTRACT).replace('"src/**"', '"src/**","docs/**"'));
    const drifted = await ari(repo, ["hook", "claude", "before-edit"], {
      stdin: JSON.stringify({
        cwd: repo.root,
        hook_event_name: "PreToolUse",
        tool_input: { file_path: `${repo.root}/src/app.ts` },
        tool_name: "Write",
      }),
    });
    expect(drifted.stdout).toContain(ACCEPT);

    const check = await ari(repo, ["check"]);
    expect(check.stdout).toContain(
      `ask a person to accept the change ('ari approve ${TASK} --contract --reason <text>')`,
    );
    const done = await ariJson<{ error: { hint: string } }>(repo, ["done"]);
    expect(done.error.hint).toBe(
      `Ask a person to accept the change ('ari approve ${TASK} --contract --reason <text>')`,
    );
    for (const text of [edit.stdout, drifted.stdout, check.stdout, done.error.hint]) {
      expect(text).not.toContain("ari amend");
    }
  });

  test("a snapshot restore that is refused for a changed contract asks a person to accept it", async () => {
    const fresh = await createRepo();
    try {
      fresh.write("src/app.ts", "a\n");
      await fresh.commitAll("base");
      await startedTask(fresh, { ...FIELDS, pack: "sdlc" });
      fresh.write(".ari/designs/add-the-feature.md", "# Design\n");
      const saved = await ariJson<{ id: string }>(fresh, ["memory", "--snapshot"]);
      fresh.write(CONTRACT, fresh.read(CONTRACT).replace('"src/**"', '"src/**","docs/**"'));

      const refused = await ari(fresh, ["memory", "--restore", saved.id]);

      expect(refused.exitCode).toBe(1);
      expect(refused.stderr).toContain(`ask a person to accept it ('ari approve ${TASK} --contract --reason <text>')`);
    } finally {
      fresh.dispose();
    }
  });
});
