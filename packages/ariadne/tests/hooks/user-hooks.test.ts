import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { HOOK_ADAPTERS } from "../../src/services/hooks/adapters";
import { agentHooksText, hooksInText } from "../../src/services/hooks/install";
import { inspectReceipts } from "../../src/services/hooks/install-receipt";
import { parseJsonObject } from "../../src/services/hooks/settings-file";
import {
  USER_AGENTS,
  USER_REGISTRATIONS,
  type UserAgent,
  userHookCommand,
  userHookPath,
  userHooksFile,
  userHooksInText,
  userHooksText,
} from "../../src/services/hooks/user-hooks";
import { diskView } from "../../src/services/integrations/file-view";
import { installManagedFile, removeManagedFile } from "../../src/services/integrations/managed-file";
import { HOOK_FILES } from "../fixtures/ari-0.7/hooks";

const GUARD = "command -v ari >/dev/null 2>&1 || exit 0; ARI_HOOK_SCOPE=user exec ari hook";
const CLAUDE_SOURCES = "startup|resume|clear|compact|fork";
const BANNED_KEYS = ["onFailure", "failClosed", "powershell", "autoMemoryEnabled"];

const RENDERED: Readonly<Record<UserAgent, string>> = {
  claude: [
    "{",
    '  "hooks": {',
    '    "SessionStart": [',
    "      {",
    '        "hooks": [',
    "          {",
    `            "command": "${GUARD} claude session-start",`,
    '            "timeout": 30,',
    '            "type": "command"',
    "          }",
    "        ],",
    `        "matcher": "${CLAUDE_SOURCES}"`,
    "      }",
    "    ]",
    "  }",
    "}",
    "",
  ].join("\n"),
  codex: [
    "{",
    '  "hooks": {',
    '    "SessionStart": [',
    "      {",
    '        "hooks": [',
    "          {",
    `            "command": "sh -c '${GUARD} codex session-start'",`,
    '            "statusMessage": "ari session-start",',
    '            "timeout": 30,',
    '            "type": "command"',
    "          }",
    "        ],",
    `        "matcher": "${CLAUDE_SOURCES}"`,
    "      }",
    "    ]",
    "  }",
    "}",
    "",
  ].join("\n"),
  copilot: [
    "{",
    '  "version": 1,',
    '  "hooks": {',
    '    "sessionStart": [',
    "      {",
    `        "bash": "${GUARD} copilot session-start",`,
    '        "timeoutSec": 30,',
    '        "type": "command"',
    "      }",
    "    ]",
    "  }",
    "}",
    "",
  ].join("\n"),
  cursor: [
    "{",
    '  "version": 1,',
    '  "hooks": {',
    '    "sessionStart": [',
    "      {",
    `        "command": "${GUARD} cursor session-start",`,
    '        "timeout": 30',
    "      }",
    "    ]",
    "  }",
    "}",
    "",
  ].join("\n"),
  gemini: [
    "{",
    '  "hooks": {',
    '    "SessionStart": [',
    "      {",
    '        "hooks": [',
    "          {",
    `            "command": "${GUARD} gemini session-start",`,
    '            "name": "ari-user-session-start",',
    '            "timeout": 30000,',
    '            "type": "command"',
    "          }",
    "        ],",
    '        "matcher": "*"',
    "      }",
    "    ]",
    "  }",
    "}",
    "",
  ].join("\n"),
};

const FOREIGN: Readonly<Record<UserAgent, string>> = {
  claude:
    '{\n  // my own settings\n  "model": "opus",\n  "hooks": {\n    "SessionStart": [{ "hooks": [{ "command": "echo mine", "type": "command" }] }]\n  }\n}\n',
  codex:
    '{\n  "hooks": {\n    "SessionStart": [{ "hooks": [{ "command": "echo mine", "type": "command" }] }]\n  }\n}\n',
  copilot:
    '{\n  "version": 1,\n  "hooks": {\n    "sessionStart": [{ "bash": "echo mine", "type": "command" }]\n  }\n}\n',
  cursor: '{\n  "version": 1,\n  "hooks": {\n    "sessionStart": [{ "command": "echo mine" }]\n  }\n}\n',
  gemini:
    '{\n  // my own settings\n  "hooks": {\n    "SessionStart": [{ "hooks": [{ "command": "echo mine", "name": "mine", "type": "command" }] }]\n  }\n}\n',
};

let fixture: string;

beforeEach(() => {
  fixture = realpathSync(mkdtempSync(join(tmpdir(), "ari-user-hooks-")));
});

afterEach(() => {
  rmSync(fixture, { force: true, recursive: true });
});

function projectAdapter(agent: UserAgent) {
  const adapter = HOOK_ADAPTERS.find((candidate) => candidate.name === agent);
  if (adapter === undefined) throw new Error(`no project adapter for ${agent}`);
  return adapter;
}

function handlerValues(text: string): Record<string, unknown>[] {
  const { hooks } = parseJsonObject("hooks", text);
  return Object.values(hooks as Record<string, unknown[]>)
    .flat()
    .flatMap((entry) => {
      const record = entry as Record<string, unknown>;
      return Array.isArray(record.hooks) ? (record.hooks as Record<string, unknown>[]) : [record];
    });
}

function sortedHandlers(text: string): string[] {
  return handlerValues(text)
    .map((handler) => JSON.stringify(handler))
    .sort();
}

function homeEnv(): Record<string, string> {
  return { HOME: join(fixture, "home") };
}

describe("the user registrations", () => {
  test("hold one session-start row for every agent", () => {
    expect(Object.keys(USER_REGISTRATIONS).sort()).toEqual([...USER_AGENTS].sort());
    for (const agent of USER_AGENTS) expect(USER_REGISTRATIONS[agent].event).toBe("session-start");
  });

  test.each(USER_AGENTS)("give %s the guarded command", (agent) => {
    const text = `${GUARD} ${agent} session-start`;
    expect(userHookCommand(agent)).toBe(agent === "codex" ? `sh -c '${text}'` : text);
  });
});

describe("the rendered user hooks", () => {
  test.each(USER_AGENTS)("for %s are exactly the frozen bytes", (agent) => {
    expect(userHooksText(agent, null)).toBe(RENDERED[agent]);
  });

  test.each(USER_AGENTS)("for %s carry none of the project-only keys", (agent) => {
    const text = userHooksText(agent, null);
    for (const key of BANNED_KEYS) expect(text).not.toContain(`"${key}"`);
    if (agent === "copilot")
      expect(Object.keys(handlerValues(text)[0] ?? {}).sort()).toEqual(["bash", "timeoutSec", "type"]);
  });

  test.each(USER_AGENTS)("for %s render again unchanged and keep the person's own entries", (agent) => {
    const once = userHooksText(agent, FOREIGN[agent]);
    expect(userHooksText(agent, once)).toBe(once);
    expect(once).toContain("echo mine");
    if (FOREIGN[agent].includes("// my own settings")) expect(once).toContain("// my own settings");
    expect(handlerValues(once)).toHaveLength(2);
  });
});

describe("one file that holds both scopes", () => {
  test.each(USER_AGENTS)("for %s keeps each scope's entries when the other is removed", (agent) => {
    const adapter = projectAdapter(agent);
    const project = agentHooksText(adapter, null);
    const both = userHooksText(agent, project);
    expect(agentHooksText(adapter, both)).toBe(both);
    expect(hooksInText(adapter, both)).toBe(true);
    expect(userHooksInText(agent, both)).toBe(true);
    const withoutUser = userHooksFile(agent, homeEnv()).remove(both);
    expect(withoutUser).toBe(project);
    const userFirst = userHooksText(agent, null);
    const bothAgain = agentHooksText(adapter, userFirst);
    expect(userHooksText(agent, bothAgain)).toBe(bothAgain);
    const remaining = userHooksFile(agent, homeEnv()).remove(bothAgain);
    if (remaining === null) throw new Error("the project entries were removed with the user entries");
    expect(agentHooksText(adapter, remaining)).toBe(remaining);
    expect(hooksInText(adapter, remaining)).toBe(true);
    expect(userHooksInText(agent, remaining)).toBe(false);
    expect(sortedHandlers(remaining)).toEqual(sortedHandlers(project));
  });

  test.each(USER_AGENTS)("for %s are told apart by each matcher", (agent) => {
    const adapter = projectAdapter(agent);
    expect(userHooksInText(agent, agentHooksText(adapter, null))).toBe(false);
    expect(hooksInText(adapter, userHooksText(agent, null))).toBe(false);
    const legacy = HOOK_FILES[agent];
    if (legacy === undefined) throw new Error(`no 0.7 fixture for ${agent}`);
    expect(userHooksInText(agent, legacy.text)).toBe(false);
  });
});

describe("the user hook file", () => {
  test("lies in each agent's home and keeps its receipts under ~/.ari", () => {
    const env = { ...homeEnv(), CLAUDE_CONFIG_DIR: join(fixture, "claude"), COPILOT_HOME: join(fixture, "copilot") };
    const home = join(fixture, "home");
    expect(userHookPath("claude", env)).toBe(join(fixture, "claude", "settings.json"));
    expect(userHookPath("codex", env)).toBe(join(home, ".codex", "hooks.json"));
    expect(userHookPath("gemini", env)).toBe(join(home, ".gemini", "settings.json"));
    expect(userHookPath("cursor", env)).toBe(join(home, ".cursor", "hooks.json"));
    expect(userHookPath("copilot", env)).toBe(join(fixture, "copilot", "hooks", "ari.json"));
    expect(userHooksFile("claude", env).receipts).toEqual({
      directory: join(home, ".ari", "receipts"),
      store: "user-hooks.json",
    });
  });

  test.each(USER_AGENTS)("for %s installs with a receipt and restores the original bytes", (agent) => {
    const env = homeEnv();
    const target = userHooksFile(agent, env);
    mkdirSync(dirname(target.file), { recursive: true });
    writeFileSync(target.file, FOREIGN[agent]);
    expect(installManagedFile(target)).toBe("updated");
    const store = inspectReceipts(target.receipts.directory, target.receipts.store);
    if (store.state !== "readable") throw new Error(`the store is ${store.state}`);
    expect(Object.keys(store.receipts)).toEqual([target.file]);
    expect(store.receipts[target.file]?.original).toBe(FOREIGN[agent]);
    removeManagedFile(target, diskView, true);
    expect(readFileSync(target.file, "utf8")).toBe(FOREIGN[agent]);
  });

  test.each(USER_AGENTS)("for %s deletes a file that ari created", (agent) => {
    const target = userHooksFile(agent, homeEnv());
    expect(installManagedFile(target)).toBe("created");
    expect(readFileSync(target.file, "utf8")).toBe(RENDERED[agent]);
    removeManagedFile(target, diskView, true);
    expect(existsSync(target.file)).toBe(false);
  });

  test("deletes an edited copilot file that holds no other hook", () => {
    const target = userHooksFile("copilot", homeEnv());
    installManagedFile(target);
    writeFileSync(target.file, RENDERED.copilot.replace('"version": 1', '"version": 1, "edited": true'));
    removeManagedFile(target, diskView, true);
    expect(existsSync(target.file)).toBe(false);
  });

  test("keeps an edited copilot file that holds the person's own hook", () => {
    const target = userHooksFile("copilot", homeEnv());
    installManagedFile(target);
    const edited = userHooksText("copilot", FOREIGN.copilot);
    writeFileSync(target.file, edited);
    removeManagedFile(target, diskView, true);
    expect(readFileSync(target.file, "utf8")).toContain("echo mine");
    expect(userHooksInText("copilot", readFileSync(target.file, "utf8"))).toBe(false);
  });
});
