import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";
import { AGENT_VARIABLES, agentVariable } from "../../src/services/agent-marker";
import type { Decision, DecisionSigner } from "../../src/services/decisions/recording";
import {
  agentPermissionPath,
  agentsMayOpenDialog,
  agentsMayStart,
  removeAgentPermission,
  writeAgentPermission,
} from "../../src/services/presence/agents";
import { requirePinnedKeys, resolvePresence } from "../../src/services/presence/method";
import { pinnedSigner, signingKeyOf } from "../../src/services/presence/pinned-key";
import { presencePreferencePath } from "../../src/services/presence/preference";
import { PRESENCE_PROVIDERS } from "../../src/services/presence/providers";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import {
  fakeTouchId,
  rejectedWith,
  setTestAccountHome,
  TEST_UNAVAILABLE,
  type TestPresence,
} from "../helpers/presence";
import { type SkKey, skKey, skSignature, USER_PRESENT } from "../helpers/sk-signature";
import { skSignerFixture } from "../helpers/sk-signer";

const REAL_PROVIDERS = { ...PRESENCE_PROVIDERS };
const SAVED = { ARI_RUN: process.env.ARI_RUN, HOME: process.env.HOME };
const STREAMS = [process.stdin, process.stdout] as const;
const SAVED_TTY = STREAMS.map((stream) => Object.getOwnPropertyDescriptor(stream, "isTTY"));
const SET_AT = "2026-12-26T10:00:00.000Z";
const UNAVAILABLE = "ApprovePresenceUnavailable";
const UNDO = "ari uninstall --presence";
const PRIVATE_MODE = 0o600;
const OPEN_MODE = 0o700;
const NO_ACCESS = 0o000;
const TEST_SETUP = join(import.meta.dir, "..", "..", "..", "..", "test-setup.ts");
const ACCOUNT_HOME_SOURCE = join(import.meta.dir, "..", "..", "src", "services", "presence", "account-home.ts");
const MODE_BITS = 0o777;
const TOUCH_ID = { method: "touch-id", publicKey: null, setAt: SET_AT, v: 1 };

const repo = perTestRepo(() => createRepo());

beforeEach(() => {
  process.env.HOME = join(repo.parent, "home");
  setTestAccountHome();
});

afterEach(() => {
  Object.assign(PRESENCE_PROVIDERS, REAL_PROVIDERS);
  for (const name of AGENT_VARIABLES) delete process.env[name];
  for (const [name, value] of Object.entries(SAVED)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  for (const [index, stream] of STREAMS.entries()) {
    const saved = SAVED_TTY[index];
    if (saved === undefined) Reflect.deleteProperty(stream, "isTTY");
    else Object.defineProperty(stream, "isTTY", saved);
  }
});

function touchId(presence: TestPresence): void {
  PRESENCE_PROVIDERS.touchId = fakeTouchId(presence);
}

function atTerminal(): void {
  for (const stream of STREAMS) Object.defineProperty(stream, "isTTY", { configurable: true, value: true });
}

function store(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
}

async function globalKey(name = "sk-key"): Promise<string> {
  const fixture = skSignerFixture(repo.parent, skKey("ed25519"), name);
  await repo.git("config", "--global", "gpg.format", "ssh");
  await repo.git("config", "--global", "user.signingkey", fixture.keyPath);
  await repo.git("config", "--global", "gpg.ssh.program", fixture.program);
  return fixture.key.publicLine.split(" ").slice(0, 2).join(" ");
}

describe("the method while agents may start the dialog", () => {
  test("stays Touch ID when a key appears in the global git config", async () => {
    touchId("accept");
    writeAgentPermission("touch-id", null);
    await globalKey();
    expect((await resolvePresence(repo.root)).method).toBe("touch-id");
  });

  test("stays the key that was set up, and another key or Touch ID does not stand in for it", async () => {
    touchId("accept");
    writeAgentPermission("key", await globalKey());
    expect((await resolvePresence(repo.root)).method).toBe("key");
    await globalKey("forged-key");
    const error = await rejectedWith(resolvePresence(repo.root), UNAVAILABLE);
    expect(error.message).toContain("is not the key that was set up");
    expect(error.hint).toContain(UNDO);
  });

  test("is never the key press at a terminal", async () => {
    touchId("unavailable");
    atTerminal();
    expect((await resolvePresence(repo.root)).method).toBe("terminal");
    writeAgentPermission("touch-id", null);
    const error = await rejectedWith(resolvePresence(repo.root), UNAVAILABLE);
    expect(error.message).toContain(TEST_UNAVAILABLE);
    expect(error.hint).toContain(UNDO);
  });

  test("must agree with confirm.json, whose demand for user verification stays", async () => {
    touchId("accept");
    const publicKey = await globalKey();
    writeAgentPermission("key", publicKey);
    const own = { method: "key", publicKey: null, requireVerified: true, setAt: SET_AT, v: 1 };
    store(presencePreferencePath(), own);
    expect(await resolvePresence(repo.root)).toMatchObject({ method: "key", requireVerified: true });
    store(presencePreferencePath(), { ...own, method: "touch-id" });
    const error = await rejectedWith(resolvePresence(repo.root), UNAVAILABLE);
    expect(error.message).toContain("asks for another method");
  });
});

describe("another HOME than the account's", () => {
  function permissionInAccountHome(value: unknown): void {
    const account = join(repo.parent, "account");
    store(join(account, ".ari", "agent-approvals.json"), value);
    PRESENCE_PROVIDERS.accountHome = () => account;
  }

  test.each([
    ["a valid permission", TOUCH_ID],
    ["a damaged one", "{"],
  ])("confirms nothing while the account's home holds %s", async (_name, value) => {
    touchId("accept");
    atTerminal();
    permissionInAccountHome(value);
    const error = await rejectedWith(resolvePresence(repo.root), UNAVAILABLE);
    expect(error.message).toContain(`HOME is ${join(repo.parent, "home")}`);
    expect(error.message).toContain(join(repo.parent, "account", ".ari", "agent-approvals.json"));
    expect(error.hint).toContain("HOME set to this account's own home directory");
  });

  test("counts a permission that cannot be looked at as present", async () => {
    touchId("accept");
    permissionInAccountHome(TOUCH_ID);
    const directory = join(repo.parent, "account", ".ari");
    chmodSync(directory, NO_ACCESS);
    try {
      expect((await rejectedWith(resolvePresence(repo.root), UNAVAILABLE)).message).toContain(directory);
    } finally {
      chmodSync(directory, OPEN_MODE);
    }
  });

  test("changes nothing without a permission there, or when the system does not know the account", async () => {
    touchId("accept");
    permissionInAccountHome(TOUCH_ID);
    rmSync(join(repo.parent, "account", ".ari", "agent-approvals.json"));
    expect((await resolvePresence(repo.root)).method).toBe("touch-id");
    PRESENCE_PROVIDERS.accountHome = () => null;
    expect((await resolvePresence(repo.root)).method).toBe("touch-id");
  });

  test("does not move the real lookup, and neither does another user name", async () => {
    const lookup = async (env: Record<string, string>): Promise<string> => {
      const script = `import { accountHome } from ${JSON.stringify(ACCOUNT_HOME_SOURCE)}; console.log(accountHome());`;
      const { exitCode, stderr, stdout } = await runProcess([process.execPath, "-e", script], {
        cwd: repo.parent,
        env: { PATH: process.env.PATH ?? "", ...env },
      });
      expect(exitCode, stderr).toBe(0);
      return stdout.trim();
    };
    const elsewhere = join(repo.parent, "elsewhere");
    const found = await lookup({ HOME: elsewhere, LOGNAME: "nobody", USER: "nobody" });
    expect(found).toStartWith("/");
    expect(found).not.toBe(elsewhere);
    expect(found).toBe(await lookup({}));
  });
});

describe("the pinned key and signed decisions", () => {
  function decisionSignedWith(key: SkKey): DecisionSigner {
    const signature = skSignature({ flags: USER_PRESENT, key, message: "decision", namespace: "ari-decision" });
    const entry = { at: SET_AT, kind: "answer" as const, payload: "", signature, signer: "a person" };
    return { sign: async () => ({ entry, payload: "" }), summary: "the test's key" };
  }

  function publicKeyOf(key: SkKey): string {
    return key.publicLine.split(" ").slice(0, 2).join(" ");
  }

  test.each(["ed25519", "ecdsa"] as const)("a signature names its %s key", (kind) => {
    const key = skKey(kind);
    const signature = skSignature({ flags: USER_PRESENT, key, message: "m", namespace: "n" });
    expect(signingKeyOf(signature)).toBe(publicKeyOf(key));
  });

  test("a signature of another key is refused", async () => {
    const pinned = skKey("ed25519");
    const decision = {} as Decision;
    const same = pinnedSigner(decisionSignedWith(pinned), publicKeyOf(pinned));
    expect((await same.sign(decision)).entry.signer).toBe("a person");
    const other = pinnedSigner(decisionSignedWith(skKey("ed25519")), publicKeyOf(pinned), "the record was kept");
    const error = await rejectedWith(other.sign(decision), "ApprovePresenceMissing");
    expect(error.message).toContain("another key than the one that was set up");
    expect(error.message).toEndWith("so the record was kept");
  });

  test("the key of every worktree with a signed decision must be the pinned one", async () => {
    touchId("accept");
    writeAgentPermission("key", await globalKey());
    const presence = await resolvePresence(repo.root);
    const side = join(repo.parent, "side");
    await repo.git("worktree", "add", "--quiet", side, "-b", "side");
    await requirePinnedKeys(presence, [repo.root, side]);

    const other = skSignerFixture(repo.parent, skKey("ed25519"), "side-key");
    await repo.git("config", "extensions.worktreeConfig", "true");
    await repo.git("-C", side, "config", "--worktree", "user.signingkey", other.keyPath);

    await requirePinnedKeys(presence, [repo.root]);
    const error = await rejectedWith(requirePinnedKeys(presence, [repo.root, side]), UNAVAILABLE);
    expect(error.message).toContain(`(in ${side})`);
  });
});

describe("the permission file", () => {
  test("is private, and gone after the undo", () => {
    expect(agentsMayStart()).toBe(false);
    writeAgentPermission("touch-id", null);
    expect(statSync(agentPermissionPath()).mode & MODE_BITS).toBe(PRIVATE_MODE);
    expect(JSON.parse(readFileSync(agentPermissionPath(), "utf8"))).toEqual({ ...TOUCH_ID, setAt: expect.any(String) });
    expect(agentsMayStart()).toBe(true);
    expect(removeAgentPermission()).toBe(true);
    expect(agentsMayStart()).toBe(false);
    expect(removeAgentPermission()).toBe(false);
  });

  test("gives nothing to an agent of ari run", () => {
    writeAgentPermission("touch-id", null);
    expect(agentsMayOpenDialog()).toBe(true);
    process.env.ARI_RUN = "run-1";
    expect(agentsMayOpenDialog()).toBe(false);
  });

  test.each([
    ["text that is no JSON", "{"],
    ["an unknown key", { ...TOUCH_ID, agents: "all" }],
    ["another version", { ...TOUCH_ID, v: 2 }],
    ["the terminal method", { ...TOUCH_ID, method: "terminal" }],
    ["a key without its public key", { ...TOUCH_ID, method: "key" }],
    ["Touch ID with a public key", { ...TOUCH_ID, publicKey: "sk-ssh-ed25519@openssh.com AAAA" }],
    ["no date", { method: "touch-id", publicKey: null, v: 1 }],
  ])("with %s is no permission, and no approval goes on beside it", async (_name, value) => {
    touchId("accept");
    atTerminal();
    store(agentPermissionPath(), value);
    expect(agentsMayStart()).toBe(false);
    const error = await rejectedWith(resolvePresence(repo.root), UNAVAILABLE);
    expect(error.message).toContain("is not a valid permission for agents");
  });
});

describe("the variables of agents", () => {
  test("are all removed before the suite starts, so it does not depend on the agent that runs it", () => {
    const setup = readFileSync(TEST_SETUP, "utf8");
    const listed = /const AGENT_VARIABLES = \[([^\]]*)\]/.exec(setup)?.[1] ?? "";
    expect([...listed.matchAll(/"(\w+)"/g)].map(([, name]) => name)).toEqual([...AGENT_VARIABLES]);
  });
});

describe("the key press at a terminal", () => {
  test.each([...AGENT_VARIABLES])("is refused when %s shows an agent", async (name) => {
    touchId("unavailable");
    atTerminal();
    expect(agentVariable()).toBeNull();
    process.env[name] = "1";
    const error = await rejectedWith(resolvePresence(repo.root), "ApproveAgentTerminal");
    expect(error.message).toContain(name);
  });

  test("is the only method that such a variable takes away", async () => {
    touchId("accept");
    process.env.CLAUDECODE = "1";
    expect((await resolvePresence(repo.root)).method).toBe("touch-id");
  });
});
