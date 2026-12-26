import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { evaluateHook } from "../../src/services/hooks/policy";
import { hookAdapter } from "../../src/services/hooks/registry";
import { DIALOG_RULE, sessionRules } from "../../src/services/hooks/session-start";
import type { HookDecision } from "../../src/services/hooks/types";
import { agentPermissionPath, removeAgentPermission, writeAgentPermission } from "../../src/services/presence/agents";
import { seededRepo, type TestRepo } from "../helpers/git-repo";
import { SESSION_RULES } from "../helpers/session-text";

const CLAUDE = hookAdapter("claude");
const CODE = "7K2M9QXA";
const OTHER = "3FW8R1TB";
const SAVED = { ARI_RUN: process.env.ARI_RUN, HOME: process.env.HOME };
const DIALOG = [
  "ari approve",
  "ari approve --json",
  `ari approve --accept ${CODE}`,
  `ari approve --accept ${CODE},${OTHER}`,
  `ari approve --accept ${CODE} --json`,
  `  ari approve --accept ${CODE}\n`,
];
const OTHER_FORMS = [
  "ari approve add-the-feature",
  'ari approve add-the-feature --answer "Plain text"',
  'ari approve add-the-feature --contract --reason "Widen it"',
  "ari approve --config",
  "ari approve --config --yes",
  "ari approve --config --revoke",
  `ari approve --accept ${CODE} --config --yes`,
  `ari approve --accept=${CODE}`,
  "ari approve --accept",
  "ari approve --accept add-the-feature",
  `ari approve --accept ${CODE} ${OTHER}`,
  `ari --json approve --accept ${CODE}`,
  `ariadne approve --accept ${CODE}`,
  `/tmp/ari approve --accept ${CODE}`,
  `bunx @r5n/ariadne approve --accept ${CODE}`,
];
const WRAPPED = [
  `HOME=/tmp/home ari approve --accept ${CODE}`,
  `PATH=/tmp/bin:$PATH ari approve --accept ${CODE}`,
  `env -u CLAUDECODE ari approve --accept ${CODE}`,
  `env HOME=/tmp/home ari approve --accept ${CODE}`,
  `script -q /dev/null ari approve --accept ${CODE}`,
  `sh -c 'ari approve --accept ${CODE}'`,
  `yes | ari approve --accept ${CODE}`,
  `ari approve --accept ${CODE} < answers`,
  `ari approve --accept ${CODE} 2>/dev/null`,
  `ari approve --accept ${CODE} &`,
  `ari approve --accept ${CODE}; ari next`,
  `ari approve --accept ${CODE}\nari next`,
  `git config --global user.signingkey /tmp/key && ari approve --accept ${CODE}`,
  `cd /tmp && ari approve --accept ${CODE}`,
  "ari approve --accept $(cat code)",
  "ari approve --accept $CODE",
];
const PERMISSION_FORMS = [
  "ari install --presence",
  "ariadne install --presence --json",
  "ari uninstall --presence",
  "sh -c 'ari install --presence'",
];

let shared: TestRepo;

beforeAll(async () => {
  shared = await seededRepo({ "src/app.ts": "a\n" });
});

afterAll(() => shared.dispose());

beforeEach(() => {
  process.env.HOME = join(shared.parent, "home");
  writeAgentPermission("touch-id", null);
});

afterEach(() => {
  removeAgentPermission();
  for (const [name, value] of Object.entries(SAVED)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

async function decision(command: string, cwd = shared.root): Promise<HookDecision> {
  const input = { command, cwd, event: "before-shell" as const, paths: [], tool: null };
  return (await evaluateHook(input, CLAUDE)).decision;
}

describe("the before-shell hook after a person let agents start the dialog", () => {
  test.each(DIALOG)("allows %j", async (command) => {
    expect(await decision(command)).toEqual({ kind: "allow" });
  });

  test.each([...OTHER_FORMS, ...WRAPPED])("denies %j and names the two forms", async (command) => {
    expect(await decision(command)).toEqual({
      kind: "deny",
      reason: expect.stringContaining("exactly 'ari approve' and 'ari approve --accept <code>[,<code>...]'"),
    });
  });

  test("still denies ari memory --restore", async () => {
    expect((await decision("ari memory --restore 20261202T101530123Z")).kind).toBe("deny");
  });

  test.each(DIALOG)("denies %j inside ari run", async (command) => {
    process.env.ARI_RUN = "run-1";
    expect((await decision(command)).kind).toBe("deny");
  });
});

describe("the before-shell hook without a valid permission", () => {
  test.each(DIALOG)("denies %j and teaches the proposal", async (command) => {
    removeAgentPermission();
    const denied = await decision(command);
    expect(denied).toEqual({ kind: "deny", reason: expect.stringContaining("with 'ari propose'") });
    expect(JSON.stringify(denied)).not.toContain("lets agents start");
  });

  test("reads a damaged file as no permission", async () => {
    mkdirSync(dirname(agentPermissionPath()), { recursive: true });
    writeFileSync(agentPermissionPath(), '{"v":1,"method":"terminal","publicKey":null,"setAt":"now"}');
    expect((await decision(`ari approve --accept ${CODE}`)).kind).toBe("deny");
  });
});

describe("the permission itself", () => {
  test.each(PERMISSION_FORMS)("stays with people for %j, in a project and outside one", async (command) => {
    for (const cwd of [shared.root, shared.parent]) {
      expect(await decision(command, cwd)).toEqual({
        kind: "deny",
        reason: expect.stringContaining("decide whether agents may start the approval dialog"),
      });
    }
  });

  test("is no file that an agent may write", async () => {
    const path = agentPermissionPath();
    const input = { command: null, cwd: shared.root, event: "before-edit" as const, paths: [path], tool: null };
    expect((await evaluateHook(input, CLAUDE)).decision.kind).toBe("deny");
    expect((await decision(`echo '{}' > ${path}`)).kind).toBe("deny");
    expect((await decision(`rm ${path}`)).kind).toBe("deny");
  });
});

describe("the rules at the session start", () => {
  test("let the agent open the dialog only while the permission is on, and never in ari run", () => {
    expect(sessionRules()).toContain(DIALOG_RULE);
    expect(sessionRules(process.env, "user")).toContain(DIALOG_RULE);
    expect(sessionRules({ ARI_RUN: "run-1" })).not.toContain(DIALOG_RULE);
    removeAgentPermission();
    expect(sessionRules()).toEqual(SESSION_RULES);
  });
});
