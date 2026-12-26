import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { confirmPresence, presenceReason, REASON_MAX_CHARS } from "../../src/services/presence/confirm";
import { resolvePresence } from "../../src/services/presence/method";
import { presencePreferencePath } from "../../src/services/presence/preference";
import { PRESENCE_PROVIDERS } from "../../src/services/presence/providers";
import type { PresenceChoice } from "../../src/services/presence/types";
import { CLI_ENTRY, entryOf, PRESENCE_ENTRY } from "../helpers/cli";
import { createRepo, perTestRepo, type TestRepo } from "../helpers/git-repo";
import {
  fakeTouchId,
  rejectedWith,
  setTestAccountHome,
  TEST_CANCELLED,
  TEST_PRESENCE_VARIABLE,
  type TestPresence,
} from "../helpers/presence";
import { skKey } from "../helpers/sk-signature";
import { type SkSignerFixture, skSignerFixture } from "../helpers/sk-signer";

const PACKAGE = join(import.meta.dir, "..", "..");
const SOURCE = join(PACKAGE, "src");
const TESTS = join(PACKAGE, "tests");
const HELPERS = join(TESTS, "helpers");
const REAL_PROVIDERS = { ...PRESENCE_PROVIDERS };
const SET_AT = "2026-12-21T10:00:00.000Z";
const HOME_VARIABLE = "HOME";
const SAVED_HOME = process.env[HOME_VARIABLE];
const STRAY_VARIABLES = {
  ARI_CONFIRM: "0",
  ARI_PRESENCE: "terminal",
  ARI_PRESENCE_METHOD: "terminal",
  ARI_TOUCH_ID: "0",
  [TEST_PRESENCE_VARIABLE]: "unavailable",
};
const REQUEST = { digest: "d", kept: "nothing was recorded", reason: "approve the design stage of t", screen: "" };

const repo = perTestRepo(() => createRepo());

beforeEach(() => {
  process.env[HOME_VARIABLE] = join(repo.parent, "home");
  setTestAccountHome();
});

afterEach(() => {
  Object.assign(PRESENCE_PROVIDERS, REAL_PROVIDERS);
  for (const variable of Object.keys(STRAY_VARIABLES)) delete process.env[variable];
  if (SAVED_HOME === undefined) delete process.env[HOME_VARIABLE];
  else process.env[HOME_VARIABLE] = SAVED_HOME;
});

function touchId(presence: TestPresence, reasons: string[] = []): void {
  PRESENCE_PROVIDERS.touchId = fakeTouchId(presence, (reason) => reasons.push(reason));
}

async function signer(target: TestRepo, scope: "--global" | "--local" = "--global"): Promise<SkSignerFixture> {
  const fixture = skSignerFixture(target.parent, skKey("ed25519"));
  await target.git("config", "--global", "gpg.format", "ssh");
  await target.git("config", scope, "user.signingkey", fixture.keyPath);
  await target.git("config", "--global", "gpg.ssh.program", fixture.program);
  return fixture;
}

function storePreference(value: unknown): void {
  const path = presencePreferencePath();
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
}

function preference(fields: Record<string, unknown>): Record<string, unknown> {
  return { method: "key", publicKey: null, requireVerified: false, setAt: SET_AT, v: 1, ...fields };
}

function methodOf(choice: PresenceChoice): string {
  return choice.method;
}

describe("the order without a stored setting", () => {
  test("a global security key comes first", async () => {
    touchId("accept");
    await signer(repo);
    const choice = await resolvePresence(repo.root);
    expect(choice).toMatchObject({ method: "key", requireVerified: false });
  });

  test("Touch ID comes next, and a key from the repository's git config is no presence key", async () => {
    touchId("accept");
    await signer(repo, "--local");
    expect(methodOf(await resolvePresence(repo.root))).toBe("touch-id");
  });

  test("the terminal comes last and needs both terminals", async () => {
    touchId("unavailable");
    const error = await rejectedWith(resolvePresence(repo.root), "ApproveNeedsTerminal");
    expect(error.message).toContain("stdin and stdout must both be terminals");
  });

  test("the stored setting is read from HOME", () => {
    expect(presencePreferencePath()).toBe(join(repo.parent, "home", ".ari", "confirm.json"));
  });
});

describe("a stored setting", () => {
  test("names the key method and passes on whether user verification is required", async () => {
    touchId("accept");
    const fixture = await signer(repo);
    const publicKey = fixture.key.publicLine.split(" ").slice(0, 2).join(" ");
    storePreference(preference({ publicKey, requireVerified: true }));
    expect(await resolvePresence(repo.root)).toMatchObject({ method: "key", requireVerified: true });
  });

  test("refuses a key other than the one that was set up", async () => {
    touchId("accept");
    await signer(repo);
    storePreference(preference({ publicKey: skKey("ed25519").publicLine.split(" ").slice(0, 2).join(" ") }));
    const error = await rejectedWith(resolvePresence(repo.root), "ApprovePresenceUnavailable");
    expect(error.message).toContain("is not the key that was set up");
  });

  test("never falls back from the key to Touch ID", async () => {
    touchId("accept");
    storePreference(preference({}));
    const error = await rejectedWith(resolvePresence(repo.root), "ApprovePresenceUnavailable");
    expect(error.message).toContain("a touch of your security key");
    expect(error.hint).toContain("with Touch ID on a Mac");
  });

  test("never falls back from Touch ID to the key", async () => {
    touchId("unavailable");
    await signer(repo);
    storePreference(preference({ method: "touch-id" }));
    const error = await rejectedWith(resolvePresence(repo.root), "ApprovePresenceUnavailable");
    expect(error.message).toContain("with Touch ID: the test has no Touch ID");
  });

  test("names Touch ID when it is available", async () => {
    touchId("accept");
    await signer(repo);
    storePreference(preference({ method: "touch-id" }));
    expect(methodOf(await resolvePresence(repo.root))).toBe("touch-id");
  });

  for (const [name, value] of [
    ["an unknown key", preference({ extra: true })],
    ["another version", preference({ v: 2 })],
    ["the terminal method", preference({ method: "terminal" })],
    ["a missing method", { publicKey: null, requireVerified: false, setAt: SET_AT, v: 1 }],
    ["text that is not JSON", "{ not json"],
  ] as const) {
    test(`with ${name} refuses instead of choosing another method`, async () => {
      touchId("accept");
      await signer(repo);
      storePreference(value);
      const error = await rejectedWith(resolvePresence(repo.root), "ApprovePresenceUnavailable");
      expect(error.message).toContain("is not a valid presence setting");
    });
  }
});

describe("what cannot change the choice", () => {
  test("environment variables and repository configuration choose nothing", async () => {
    Object.assign(process.env, STRAY_VARIABLES);
    await repo.git("config", "ari.presence", "terminal");
    repo.write(".ari/presence.json", JSON.stringify({ method: "terminal" }));
    touchId("accept");
    expect(methodOf(await resolvePresence(repo.root))).toBe("touch-id");
    await signer(repo);
    expect(methodOf(await resolvePresence(repo.root))).toBe("key");
  });

  test("only the test helper reads ARI_TEST_PRESENCE and replaces the providers", async () => {
    const readers: string[] = [];
    const replacers: string[] = [];
    for (const [base, prefix] of [
      [SOURCE, "src"],
      [HELPERS, "tests/helpers"],
    ] as const) {
      for await (const path of new Glob("**/*.ts").scan(base)) {
        const text = readFileSync(join(base, path), "utf8");
        if (text.includes("ARI_TEST_PRESENCE")) readers.push(`${prefix}/${path}`);
        if (/PRESENCE_PROVIDERS\.\w+ =/.test(text)) replacers.push(`${prefix}/${path}`);
      }
    }
    expect(readers).toEqual(["tests/helpers/presence.ts"]);
    expect(replacers).toEqual(["tests/helpers/presence.ts"]);
  });

  test("no test starts a form that asks for presence through the plain entry, which would show a real dialog", async () => {
    for (const argv of [
      ["approve"],
      ["approve", "--json"],
      ["approve", "--accept", "x"],
      ["approve", "x"],
      ["approve", "x", "--answer", "y"],
      ["approve", "x", "--contract", "--reason", "y"],
      ["approve", "--config", "--revoke"],
      ["--json", "approve", "x"],
      ["install", "--presence"],
      ["uninstall", "--presence"],
      ["--json", "install", "--presence"],
    ]) {
      expect([argv, entryOf(argv)]).toEqual([argv, PRESENCE_ENTRY]);
    }
    expect(entryOf(["next"])).toBe(CLI_ENTRY);
    const direct: string[] = [];
    for await (const path of new Glob("**/*.test.ts").scan(TESTS)) {
      const text = readFileSync(join(TESTS, path), "utf8");
      if (/\bCLI_ENTRY\b[^\n]*(?:\bapprove\b|--presence\b)/.test(text)) direct.push(path);
    }
    expect(direct).toEqual([]);
  });
});

describe("confirming", () => {
  test("Touch ID gets one clean line of reason text", async () => {
    const reasons: string[] = [];
    touchId("accept", reasons);
    const result = await confirmPresence({ method: "touch-id" }, { ...REQUEST, reason: "approve\n 2 in x\u0007" });
    expect(result).toEqual({ method: "touch-id" });
    expect(reasons).toEqual(["approve 2 in x\\u0007"]);
  });

  test("a long reason is cut to the limit", () => {
    const reason = presenceReason("x".repeat(REASON_MAX_CHARS * 2));
    expect(reason).toHaveLength(REASON_MAX_CHARS);
    expect(reason.endsWith("…")).toBe(true);
  });

  test("a cancelled dialog records nothing and an unavailable one says so", async () => {
    touchId("cancel");
    const cancelled = await rejectedWith(confirmPresence({ method: "touch-id" }, REQUEST), "ApproveNotConfirmed");
    expect(cancelled.message).toContain(TEST_CANCELLED);
    touchId("unavailable");
    await rejectedWith(confirmPresence({ method: "touch-id" }, REQUEST), "ApprovePresenceUnavailable");
  });

  test("the terminal method refuses without terminals", async () => {
    const error = await rejectedWith(confirmPresence({ method: "terminal" }, REQUEST), "ApproveNeedsTerminal");
    expect(error.hint).toContain("A person runs the command in a terminal");
  });
});
