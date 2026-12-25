import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { designStage, failure, taskRecord, trustedCommands } from "../helpers/approve-tasks";
import { type AriResult, ari, expectOk, testPresence } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { TEST_REASONS_VARIABLE } from "../helpers/presence";
import {
  allowSigners,
  entryAt,
  NAMESPACE,
  requireSigning,
  SIGNER,
  SIGNERS_PATH,
  verifiesWith,
} from "../helpers/signing";
import { skKey } from "../helpers/sk-signature";
import { SK_FLAGS_VARIABLE, SK_LOG_VARIABLE, type SkSignerFixture, skSignerFixture } from "../helpers/sk-signer";

type Signed = { namespace: string; message: string };

const PRESENCE_NAMESPACE = "ari-presence";
const UNTOUCHED = "0";
const TOUCHED = "1";
const VERIFIED = "5";
const EXECUTABLE_MODE = 0o755;
const CONFIRM_LINE = "\n\n  Touch your security key once to confirm.\n";
const SIGN_LINE = "\n\n  Touch your security key once to sign the decision.\n";
const REFUSED = "the key was not touched in time";
const TRUST_KEPT = "so the trust record was kept";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function globalSecurityKey(): Promise<SkSignerFixture> {
  const fixture = skSignerFixture(repo.parent, skKey("ed25519"));
  await repo.git("config", "--global", "gpg.format", "ssh");
  await repo.git("config", "--global", "user.signingkey", fixture.keyPath);
  await repo.git("config", "--global", "gpg.ssh.program", fixture.program);
  return fixture;
}

async function refusingKey(): Promise<void> {
  const program = join(repo.parent, "refusing-signer");
  writeFileSync(program, `#!/bin/sh\necho "${REFUSED}" >&2\nexit 1\n`);
  chmodSync(program, EXECUTABLE_MODE);
  await repo.git("config", "--global", "gpg.ssh.program", program);
}

async function signingTask(): Promise<string> {
  const { key } = await globalSecurityKey();
  allowSigners(repo, [`${SIGNER} namespaces="${NAMESPACE}" ${key.publicLine}`]);
  requireSigning(repo);
  await repo.commitAll("require signed decisions with a security key");
  return designStage(repo);
}

function signLog(): string {
  return join(repo.parent, "sk-signed.log");
}

function reasonLog(): string {
  return join(repo.parent, "touch-id-reasons.log");
}

function signed(): Signed[] {
  if (!existsSync(signLog())) return [];
  return readFileSync(signLog(), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Signed);
}

async function decideWithKey(argv: readonly string[], flags = TOUCHED): Promise<AriResult> {
  const result = await ari(repo, [...argv, "--json"], {
    env: {
      ...testPresence("accept"),
      [SK_FLAGS_VARIABLE]: flags,
      [SK_LOG_VARIABLE]: signLog(),
      [TEST_REASONS_VARIABLE]: reasonLog(),
    },
  });
  expect(existsSync(reasonLog())).toBe(false);
  return result;
}

describe("a security key without a signing policy", () => {
  test("signs one ari-presence challenge and records the approval once the key reports a touch", async () => {
    await globalSecurityKey();
    const id = await designStage(repo);

    const result = await decideWithKey(["approve", id]);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain(CONFIRM_LINE);
    expect(signed()).toEqual([
      {
        message: expect.stringMatching(/^ari-presence v1\ndigest [0-9a-f]{64}\nnonce [0-9a-f]{64}\n$/),
        namespace: PRESENCE_NAMESPACE,
      },
    ]);
    expect(taskRecord(repo, id).approvals).toEqual([expect.objectContaining({ by: "Ari Tester", stage: "design" })]);
    expect(taskRecord(repo, id).signatures).toBeUndefined();
  });

  test("records nothing when the challenge signature carries no touch", async () => {
    await globalSecurityKey();
    const id = await designStage(repo);
    const before = taskRecord(repo, id);

    const result = await decideWithKey(["approve", id], UNTOUCHED);

    expect(result.exitCode).toBe(1);
    expect(failure(result)._tag).toBe("ApprovePresenceMissing");
    expect(taskRecord(repo, id)).toEqual(before);
  });

  test("confirms a revoke with the challenge too", async () => {
    await globalSecurityKey();
    await trustedCommands(repo);

    const result = await decideWithKey(["approve", "--config", "--revoke"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ action: "revoked" });
    expect(signed().map((entry) => entry.namespace)).toEqual([PRESENCE_NAMESPACE]);
  });

  test("says that the trust record was kept when the key was not touched or does not sign", async () => {
    await globalSecurityKey();
    await trustedCommands(repo);

    const untouched = failure(await decideWithKey(["approve", "--config", "--revoke"], UNTOUCHED));
    await refusingKey();
    const refused = failure(await decideWithKey(["approve", "--config", "--revoke"]));

    expect([untouched._tag, refused._tag]).toEqual(["ApprovePresenceMissing", "ApproveNotConfirmed"]);
    expect(untouched.message).toEndWith(TRUST_KEPT);
    expect(refused.message).toEndWith(TRUST_KEPT);
  });
});

describe("a security key under a signing policy", () => {
  test("takes the decision's own signature as the touch and signs no challenge", async () => {
    const id = await signingTask();

    const result = await decideWithKey(["approve", id]);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain(SIGN_LINE);
    expect(signed().map((entry) => entry.namespace)).toEqual([NAMESPACE]);
    const record = taskRecord(repo, id);
    expect(record.approvals).toHaveLength(1);
    expect(await verifiesWith(repo, repo.read(SIGNERS_PATH), entryAt(record, 0))).toBe(true);
  });

  test("records nothing when the decision's signature carries no touch", async () => {
    const id = await signingTask();
    const before = taskRecord(repo, id);

    const result = await decideWithKey(["approve", id], UNTOUCHED);

    expect(result.exitCode).toBe(1);
    expect(failure(result)).toMatchObject({
      _tag: "ApprovePresenceMissing",
      message: expect.stringContaining("the user-presence flag is clear"),
    });
    expect(signed().map((entry) => entry.namespace)).toEqual([NAMESPACE]);
    expect(taskRecord(repo, id)).toEqual(before);
  });

  test("records an answer signed with a touch and user verification", async () => {
    const id = await signingTask();
    await expectOk(repo, ["task", id, "--block", "Which format?"]);

    const result = await decideWithKey(["approve", id, "--answer", "Plain"], VERIFIED);

    expect(result.exitCode).toBe(0);
    expect(taskRecord(repo, id).status).toBe("active");
    expect(signed().map((entry) => entry.namespace)).toEqual([NAMESPACE]);
  });
});

describe("a security key that refuses to sign", () => {
  test.each([
    ["the challenge", async () => globalSecurityKey().then(() => designStage(repo))],
    ["the decision", signingTask],
  ])("fails on %s without asking Touch ID or the terminal instead", async (_name, prepare) => {
    const id = await prepare();
    await refusingKey();
    const before = taskRecord(repo, id);

    const result = await decideWithKey(["approve", id]);

    expect(result.exitCode).toBe(1);
    expect(failure(result)).toMatchObject({ _tag: "ApproveNotConfirmed", message: expect.stringContaining(REFUSED) });
    expect(result.stderr).not.toContain("[y/N]");
    expect(taskRecord(repo, id)).toEqual(before);
  });
});
