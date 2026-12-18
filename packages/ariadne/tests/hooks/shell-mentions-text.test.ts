import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluateHook } from "../../src/services/hooks/policy";
import { hookAdapter } from "../../src/services/hooks/registry";
import { startedTask } from "../helpers/cli";
import { seededRepo, type TestRepo } from "../helpers/git-repo";

const CLAUDE = hookAdapter("claude");
const TASK = "add-the-feature";
const PACKAGE = join(import.meta.dir, "..", "..");
const RUN_VARIABLE = "ARI_RUN";
const RUN_ID = "20261216T120000000Z";
const SCOPE_RULE = "- Change only files inside the active task's scope.";
const UNATTENDED_SCOPE_RULE =
  "- Work only on the active task, inside its scope. Under .ari/, edit only the task's design, and its contract only when the stage asks for it.";
const STATE_RULE =
  "- Read ari's state with 'ari task <id> --json', 'ari next --json', 'ari context', cat or jq, and change files with your editor tool: the shell hook stops a command that can write and names ari's own files under .ari/.";
const STATE_REASON = `the command names .ari/tasks/${TASK}.json, which only ari writes, and ari does not resolve what its 'python3' writes; read ari's state with 'ari task <id> --json', 'ari next --json', 'ari context', cat or jq, change a design or a contract with your editor tool, or ask a person to run the command`;
const LOCKED_REASON = `the command names src/locked.ts, which task "${TASK}" locks, and ari does not resolve what its 'bash' writes; run it with literal paths so that ari can check it, or ask a person to run it`;
const FIVE_RULES = "five fixed rules";
const DESIGN_RUN_DENY = "Inside an unattended run (`ARI_RUN` set) rule 3 denies with the same reason instead of asking";
const REFERENCE_RUN_DENY = "deny instead inside an unattended run";
const RUN_CLAUSE =
  "the `before-shell` hook denies, with the same reason, a command for which it would otherwise ask, because nobody is there to answer";
const FED_REASON =
  "the command names .ari/tasks/x.json, which only ari writes, and ari does not resolve what its 'python3' writes;";
const AGENTS_TRACKING = "rule 3 follows only literal `cd`, `pushd` and `popd`";

let repo: TestRepo;

beforeAll(async () => {
  repo = await seededRepo({ "src/app.ts": "a\n", "src/locked.ts": "frozen\n" });
  await startedTask(repo, {
    checks: { app: { run: "test -f src/app.ts" } },
    criteria: [{ checks: ["app"], id: "AC-1", text: "The app exists" }],
    lock: ["src/locked.ts"],
    scope: ["src/**"],
    title: "Add the feature",
  });
});

afterAll(() => {
  repo.dispose();
});

async function sessionLines(): Promise<string[]> {
  const input = { command: null, cwd: repo.root, event: "session-start" as const, paths: [], tool: null };
  const { decision } = await evaluateHook(input, CLAUDE);
  return decision.kind === "context" ? decision.text.split("\n") : [];
}

async function reason(command: string): Promise<string> {
  const input = { command, cwd: repo.root, event: "before-shell" as const, paths: [], tool: null };
  const { decision } = await evaluateHook(input, CLAUDE);
  return "reason" in decision ? decision.reason : "";
}

function read(path: string): string {
  return readFileSync(join(PACKAGE, path), "utf8");
}

describe("the reasons of rule 3", () => {
  test("a name of ari's state gives the path, the writer and the ways to read state", async () => {
    const command = `python3 - <<'EOF'\njson.dump({}, open('.ari/tasks/${TASK}.json', 'w'))\nEOF`;

    expect(await reason(command)).toBe(STATE_REASON);
  });

  test("a name of a locked file gives the file and the task that locks it", async () => {
    expect(await reason("bash -c 'rm src/locked.ts'")).toBe(LOCKED_REASON);
  });

  test("a script that the line writes with literal paths and then runs names the program that runs it", async () => {
    const script = join(tmpdir(), "ari-fix.py");
    const command = `cat > ${script} <<'EOF' && python3 ${script}\nopen('.ari/tasks/x.json','w')\nEOF`;

    expect(await reason(command)).toStartWith(FED_REASON);
  });
});

describe("the session start", () => {
  test("tells agents how to read ari's state right after the scope rule", async () => {
    const lines = await sessionLines();

    expect(lines[lines.indexOf(SCOPE_RULE) + 1]).toBe(STATE_RULE);
  });

  test("tells an unattended agent the same right after the line on the active task", async () => {
    process.env[RUN_VARIABLE] = RUN_ID;
    try {
      const lines = await sessionLines();

      expect(lines[lines.indexOf(UNATTENDED_SCOPE_RULE) + 1]).toBe(STATE_RULE);
    } finally {
      delete process.env[RUN_VARIABLE];
    }
  });
});

describe("the documentation", () => {
  test("gives the new session-start line and five fixed rules", () => {
    expect(read("docs/reference.md")).toContain(STATE_RULE);
    expect(read("docs/design.md")).toContain(FIVE_RULES);
    expect(read("README.md")).toContain(FIVE_RULES);
  });

  test("says that rule 3 denies inside an unattended run", () => {
    expect(read("docs/design.md")).toContain(DESIGN_RUN_DENY);
    expect(read("docs/reference.md")).toContain(REFERENCE_RUN_DENY);
  });

  test("names the deny among what ARI_RUN changes, in the design and the reference", () => {
    expect(read("docs/design.md")).toContain(RUN_CLAUSE);
    expect(read("docs/reference.md")).toContain(RUN_CLAUSE);
  });

  test("names the bounded tracking of rule 3 in the package guide", () => {
    expect(read("AGENTS.md")).toContain(AGENTS_TRACKING);
  });
});
