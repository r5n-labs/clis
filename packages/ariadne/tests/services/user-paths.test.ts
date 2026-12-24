import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { inspectReceipts } from "../../src/services/hooks/install-receipt";
import { scopeBase } from "../../src/services/integrations/scope";
import {
  claudeHome,
  codexHome,
  copilotHome,
  cursorHome,
  geminiHome,
  userHome,
  userReceipts,
  userState,
} from "../../src/services/integrations/user-paths";
import { cliEnv } from "../helpers/cli";
import { createRepo } from "../helpers/git-repo";

const RECEIPT_MODULE = join(import.meta.dir, "..", "..", "src", "services", "hooks", "install-receipt.ts");
const WRITERS = 4;
const KEYS_PER_WRITER = 40;
const STORE = "user-hooks.json";
const RESOLVERS = [userHome, claudeHome, codexHome, geminiHome, cursorHome, copilotHome, userState, userReceipts];

let fixture: string;

beforeEach(() => {
  fixture = realpathSync(mkdtempSync(join(tmpdir(), "ari-user-paths-")));
});

afterEach(() => {
  rmSync(fixture, { force: true, recursive: true });
});

describe("the user home", () => {
  test("is HOME when it is set and the account's home otherwise", () => {
    expect(userHome({ HOME: fixture })).toBe(fixture);
    expect(userHome({ HOME: "" })).toBe(homedir());
    expect(userHome({})).toBe(homedir());
  });

  test("places ari's own state under it", () => {
    expect(userState({ HOME: fixture })).toBe(join(fixture, ".ari"));
    expect(userReceipts({ HOME: fixture })).toBe(join(fixture, ".ari", "receipts"));
  });
});

describe("the agent homes", () => {
  test("fall back to their directory under the user home", () => {
    const env = { HOME: fixture };
    expect(claudeHome(env)).toBe(join(fixture, ".claude"));
    expect(codexHome(env)).toBe(join(fixture, ".codex"));
    expect(geminiHome(env)).toBe(join(fixture, ".gemini"));
    expect(cursorHome(env)).toBe(join(fixture, ".cursor"));
    expect(copilotHome(env)).toBe(join(fixture, ".copilot"));
  });

  test("follow the variable that each agent reads", () => {
    const env = {
      CLAUDE_CONFIG_DIR: join(fixture, "claude"),
      CODEX_HOME: join(fixture, "codex"),
      COPILOT_HOME: join(fixture, "copilot"),
      GEMINI_CLI_HOME: join(fixture, "gemini"),
      HOME: join(fixture, "home"),
    };
    expect(claudeHome(env)).toBe(join(fixture, "claude"));
    expect(codexHome(env)).toBe(join(fixture, "codex"));
    expect(copilotHome(env)).toBe(join(fixture, "copilot"));
    expect(geminiHome(env)).toBe(join(fixture, "gemini", ".gemini"));
    expect(cursorHome(env)).toBe(join(fixture, "home", ".cursor"));
  });

  test("treat an empty variable as unset and resolve a relative one", () => {
    const empty = { CLAUDE_CONFIG_DIR: "", CODEX_HOME: "", COPILOT_HOME: "", GEMINI_CLI_HOME: "", HOME: fixture };
    expect(claudeHome(empty)).toBe(join(fixture, ".claude"));
    expect(codexHome(empty)).toBe(join(fixture, ".codex"));
    expect(copilotHome(empty)).toBe(join(fixture, ".copilot"));
    expect(geminiHome(empty)).toBe(join(fixture, ".gemini"));
    expect(codexHome({ CODEX_HOME: "relative/codex", HOME: fixture })).toBe(resolve("relative/codex"));
  });

  test("never leave a fixture that every variable points into", () => {
    const env = {
      CLAUDE_CONFIG_DIR: join(fixture, "a"),
      CODEX_HOME: join(fixture, "b"),
      COPILOT_HOME: join(fixture, "c"),
      GEMINI_CLI_HOME: join(fixture, "d"),
      HOME: join(fixture, "e"),
    };
    for (const resolver of RESOLVERS) {
      const path = relative(fixture, resolver(env));
      expect(path.startsWith("..") || path.startsWith("/")).toBe(false);
    }
  });
});

describe("the user scope", () => {
  test("bases its files and receipts on HOME", async () => {
    const saved = process.env.HOME;
    process.env.HOME = fixture;
    try {
      const user = await scopeBase("user", fixture);
      expect(user).toEqual({ base: fixture, receipts: join(fixture, ".ari", "receipts"), scope: "user" });
    } finally {
      process.env.HOME = saved;
    }
  });
});

describe("a receipt store", () => {
  test("keeps every key that concurrent writers add", async () => {
    const state = join(fixture, "receipts");
    const script = [
      `import { writeReceipt } from ${JSON.stringify(RECEIPT_MODULE)};`,
      "const [state, writer] = process.argv.slice(2);",
      `for (let key = 0; key < ${KEYS_PER_WRITER}; key += 1) {`,
      `  writeReceipt(state, \`/home/\${writer}/\${key}\`, { installed: "x", original: null }, ${JSON.stringify(STORE)});`,
      "}",
    ].join("\n");
    const writerFile = join(fixture, "writer.ts");
    writeFileSync(writerFile, script);
    const writers = Array.from({ length: WRITERS }, (_, writer) =>
      Bun.spawn([process.execPath, writerFile, state, String(writer)], {
        cwd: fixture,
        stderr: "pipe",
        stdout: "ignore",
      }),
    );
    const codes = await Promise.all(writers.map((writer) => writer.exited));
    expect(codes).toEqual(Array.from({ length: WRITERS }, () => 0));
    const store = inspectReceipts(state, STORE);
    if (store.state !== "readable") throw new Error(`the store is ${store.state}`);
    expect(Object.keys(store.receipts)).toHaveLength(WRITERS * KEYS_PER_WRITER);
  });
});

describe("the test environment of a CLI run", () => {
  test("drops the agent homes and the hook scope and turns the update check off", async () => {
    const repo = await createRepo();
    try {
      const carried = {
        ARI_HOOK_SCOPE: "user",
        CLAUDE_CONFIG_DIR: fixture,
        CODEX_HOME: fixture,
        COPILOT_HOME: fixture,
        GEMINI_CLI_HOME: fixture,
      };
      const env = cliEnv({ ...repo, env: { ...repo.env, ...carried } });
      for (const name of Object.keys(carried)) expect(env[name]).toBeUndefined();
      expect(env.ARI_UPDATE_CHECK).toBe("0");
      expect(env.HOME).toBe(join(repo.parent, "home"));
    } finally {
      repo.dispose();
    }
  });

  test("starts with the update check off and no hook scope", () => {
    expect(process.env.ARI_UPDATE_CHECK).toBe("0");
    expect(process.env.ARI_HOOK_SCOPE).toBeUndefined();
  });
});
