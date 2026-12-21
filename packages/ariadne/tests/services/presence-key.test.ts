import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import type { SigningSetup } from "../../src/services/decisions/git-signing";
import {
  confirmWithKey,
  PRESENCE_NAMESPACE,
  presenceChallenge,
  presenceKey,
  requireSignaturePresence,
} from "../../src/services/presence/challenge";
import { createRepo, perTestRepo, type TestRepo } from "../helpers/git-repo";
import { rejectedWith } from "../helpers/presence";
import { makeKey } from "../helpers/signing";
import { skKey, skSignature } from "../helpers/sk-signature";
import {
  SK_FLAGS_VARIABLE,
  SK_LOG_VARIABLE,
  SK_OTHER_KEY_VARIABLE,
  type SkSignerFixture,
  skSignerFixture,
  writeOtherKey,
} from "../helpers/sk-signer";

const SOURCE = join(import.meta.dir, "..", "..", "src");
const DIGEST = "batch-digest-1";
const NONCE = /^nonce ([0-9a-f]{64})$/m;
const VARIABLES = [SK_FLAGS_VARIABLE, SK_LOG_VARIABLE, SK_OTHER_KEY_VARIABLE] as const;

const repo = perTestRepo(() => createRepo());

beforeEach(async () => {
  await repo.commitAll("base");
});

afterEach(() => {
  for (const variable of VARIABLES) delete process.env[variable];
});

async function globalSigner(target: TestRepo, kind: "ed25519" | "ecdsa" = "ed25519"): Promise<SkSignerFixture> {
  const fixture = skSignerFixture(target.parent, skKey(kind));
  await target.git("config", "--global", "gpg.format", "ssh");
  await target.git("config", "--global", "user.signingkey", fixture.keyPath);
  await target.git("config", "--global", "gpg.ssh.program", fixture.program);
  return fixture;
}

async function setupOf(target: TestRepo): Promise<SigningSetup> {
  const key = await presenceKey(target.root);
  if (key.setup === null) throw new Error(`expected a presence key: ${key.reason}`);
  return key.setup;
}

function signedMessages(path: string): { namespace: string; message: string }[] {
  return readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { namespace: string; message: string });
}

async function repositoryState(target: TestRepo): Promise<string> {
  return target.git("status", "--porcelain", "--untracked-files=all", "--ignored");
}

describe("which signing key counts as a presence key", () => {
  test("an sk key in the global git config counts", async () => {
    const fixture = await globalSigner(repo);
    const setup = await setupOf(repo);
    expect(setup.keyScope).toBe("global");
    expect(setup.keyType).toBe("sk-ssh-ed25519@openssh.com");
    expect(setup.program).toBe(fixture.program);
  });

  test("the same key set in the repository's git config does not", async () => {
    const fixture = skSignerFixture(repo.parent, skKey("ed25519"));
    await repo.git("config", "--global", "gpg.format", "ssh");
    await repo.git("config", "user.signingkey", fixture.keyPath);
    const key = await presenceKey(repo.root);
    expect(key.setup).toBeNull();
    expect(key.reason).toContain("user.signingkey is set in the local git config");
  });

  test("a global key that is not a security key does not", async () => {
    const plain = await makeKey(repo, "plain");
    await repo.git("config", "--global", "gpg.format", "ssh");
    await repo.git("config", "--global", "user.signingkey", plain.path);
    const key = await presenceKey(repo.root);
    expect(key.reason).toBe("the signing key is ssh-ed25519, not a security key (sk-…)");
  });

  test("a signing program from the repository's git config is still refused", async () => {
    const fixture = await globalSigner(repo);
    await repo.git("config", "gpg.ssh.program", fixture.program);
    const key = await presenceKey(repo.root);
    expect(key.reason).toContain("gpg.ssh.program is set in the local git config");
  });
});

describe("the key challenge", () => {
  test("signs the digest and a fresh nonce in the ari-presence namespace and writes nothing", async () => {
    await globalSigner(repo);
    const log = join(repo.parent, "signed.log");
    process.env[SK_LOG_VARIABLE] = log;
    const before = await repositoryState(repo);
    const setup = await setupOf(repo);
    await confirmWithKey(setup, DIGEST, false);
    await confirmWithKey(setup, DIGEST, false);
    const [first, second] = signedMessages(log);
    expect(first?.namespace).toBe(PRESENCE_NAMESPACE);
    expect(first?.message).toStartWith(`ari-presence v1\ndigest ${DIGEST}\nnonce `);
    const nonces = [first, second].map((entry) => NONCE.exec(entry?.message ?? "")?.[1]);
    expect(nonces[0]).toHaveLength(64);
    expect(nonces[1]).toHaveLength(64);
    expect(nonces[0]).not.toBe(nonces[1]);
    expect(await repositoryState(repo)).toBe(before);
  });

  test("accepts an ecdsa security key that reports a touch", async () => {
    await globalSigner(repo, "ecdsa");
    expect(await confirmWithKey(await setupOf(repo), DIGEST, false)).toBeUndefined();
  });

  test("refuses a signature whose user-presence flag is clear", async () => {
    await globalSigner(repo);
    process.env[SK_FLAGS_VARIABLE] = "0";
    const error = await rejectedWith(confirmWithKey(await setupOf(repo), DIGEST, false), "ApprovePresenceMissing");
    expect(error.message).toContain("the user-presence flag is clear");
  });

  test("requires the user-verified flag only when asked", async () => {
    await globalSigner(repo);
    const setup = await setupOf(repo);
    process.env[SK_FLAGS_VARIABLE] = "1";
    const error = await rejectedWith(confirmWithKey(setup, DIGEST, true), "ApprovePresenceMissing");
    expect(error.message).toContain("the user-verified flag is clear");
    process.env[SK_FLAGS_VARIABLE] = "5";
    await confirmWithKey(setup, DIGEST, true);
  });

  test("refuses a signature by a key other than the configured one", async () => {
    await globalSigner(repo);
    process.env[SK_OTHER_KEY_VARIABLE] = writeOtherKey(repo.parent, skKey("ed25519"));
    const error = await rejectedWith(confirmWithKey(await setupOf(repo), DIGEST, false), "ApprovePresenceMissing");
    expect(error.message).toContain("does not verify against your configured signing key");
  });

  test("a signing program that fails means presence was not confirmed", async () => {
    const fixture = await globalSigner(repo);
    process.env[SK_FLAGS_VARIABLE] = "1";
    const setup = { ...(await setupOf(repo)), keyFile: `${fixture.keyPath}-missing` };
    const error = await rejectedWith(confirmWithKey(setup, DIGEST, false), "ApproveNotConfirmed");
    expect(error.message).toContain("could not sign the presence challenge");
  });

  test("checks the namespace and the key type of a signature", () => {
    const touched = skSignature({ flags: 1, key: skKey("ed25519"), message: "m", namespace: "ari-decision" });
    expect(() => requireSignaturePresence(touched, "ari-decision", false)).not.toThrow();
    expect(() => requireSignaturePresence(touched, PRESENCE_NAMESPACE, false)).toThrow(
      "the signature is for the namespace ari-decision, not ari-presence",
    );
    expect(() => requireSignaturePresence("not a signature", PRESENCE_NAMESPACE, false)).toThrow(
      "the signature cannot be read",
    );
  });

  test("every challenge carries a different nonce", () => {
    const messages = new Set(Array.from({ length: 16 }, () => presenceChallenge(DIGEST)));
    expect(messages.size).toBe(16);
  });

  test("no source file trusts the key inside a signature", async () => {
    const named: string[] = [];
    for await (const path of new Glob("**/*.ts").scan(SOURCE)) {
      if (readFileSync(join(SOURCE, path), "utf8").includes("check-novalidate")) named.push(path);
    }
    expect(named).toEqual([]);
  });
});
