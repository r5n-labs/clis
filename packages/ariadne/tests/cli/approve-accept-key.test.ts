import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  acceptOverPipes,
  askedReasons,
  codeOf,
  edit,
  okIn,
  proposalFiles,
  propose,
  proposedAnswers,
  recordIn,
  reported,
  UNTRUSTED,
  widenScope,
} from "../helpers/approve-batch";
import { refusal, SIGNER_REFUSED, signerThat } from "../helpers/approve-signer";
import { COMMANDS, failure, REASON, taskRecord, trustFiles } from "../helpers/approve-tasks";
import { type AriResult, ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { featureContract, featureTask } from "../helpers/run";
import { allowSigners, NAMESPACE, requireSigning, SIGNER, signaturesOf } from "../helpers/signing";
import { skKey } from "../helpers/sk-signature";
import { SK_FLAGS_VARIABLE, SK_LOG_VARIABLE, type SkSignerFixture, skSignerFixture } from "../helpers/sk-signer";

type Signed = { namespace: string; message: string };

const PRESENCE_NAMESPACE = "ari-presence";
const TOUCHED = "1";
const UNTOUCHED = "0";
const SECOND_TURN = 2;
const DIGEST = /\ndigest ([0-9a-f]{64})\n/;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function securityKey(): Promise<SkSignerFixture> {
  const fixture = skSignerFixture(repo.parent, skKey("ed25519"));
  await repo.git("config", "--global", "gpg.format", "ssh");
  await repo.git("config", "--global", "user.signingkey", fixture.keyPath);
  await repo.git("config", "--global", "gpg.ssh.program", fixture.program);
  return fixture;
}

async function signingPolicy(): Promise<SkSignerFixture> {
  const fixture = await securityKey();
  allowSigners(repo, [`${SIGNER} namespaces="${NAMESPACE}" ${fixture.key.publicLine}`]);
  requireSigning(repo);
  await repo.commitAll("require signed decisions with a security key");
  return fixture;
}

function signLog(): string {
  return join(repo.parent, "sk-signed.log");
}

function signed(): Signed[] {
  if (!existsSync(signLog())) return [];
  return readFileSync(signLog(), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Signed);
}

async function acceptWithKey(codes: readonly string[], flags = TOUCHED, env = {}): Promise<AriResult> {
  const result = await acceptOverPipes(repo, codes, {
    env: { [SK_FLAGS_VARIABLE]: flags, [SK_LOG_VARIABLE]: signLog(), ...env },
  });
  expect(askedReasons(repo)).toEqual([]);
  return result;
}

describe("a security key and a batch without a signing policy", () => {
  test("one challenge confirms both decisions, and one touch without presence confirms neither", async () => {
    await securityKey();
    const { codes, first, second, side } = await proposedAnswers(repo);
    const untouched = await acceptWithKey(codes, UNTOUCHED);
    const kept = [recordIn(repo.root, first).status, recordIn(side, second).status];

    const result = await acceptWithKey(codes);

    expect(failure(untouched)._tag).toBe("ApprovePresenceMissing");
    expect(kept).toEqual(["blocked", "blocked"]);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stderr).toContain("\n\n  Touch your security key once to confirm these 2 decisions.\n");
    expect(signed().map(({ namespace }) => namespace)).toEqual([PRESENCE_NAMESPACE, PRESENCE_NAMESPACE]);
    expect([recordIn(repo.root, first).status, recordIn(side, second).status]).toEqual(["active", "active"]);
  });

  test("the confirmed digest covers every decision: it stays for the same batch and changes with either", async () => {
    await securityKey();
    const { codes, first, second } = await proposedAnswers(repo);
    const digest = async (batch: readonly string[]): Promise<string> => {
      await acceptWithKey(batch, UNTOUCHED);
      return DIGEST.exec(signed().at(-1)?.message ?? "")?.[1] ?? "";
    };
    const before = await digest(codes);
    const again = await digest(codes);
    const otherFirst = await propose(repo, first, "--answer", "Something else");
    const withFirst = await digest([otherFirst, codes[1]]);
    edit(join(proposalFiles(repo), `${second}.answer.json`), "Markdown", "Another text");
    const withSecond = await digest([otherFirst, await codeOf(repo, "answer", second)]);
    const alone = await digest([otherFirst]);

    expect(before).toMatch(/^[0-9a-f]{64}$/);
    expect(again).toBe(before);
    expect(new Set([before, withFirst, withSecond, alone]).size).toBe(4);
  });
});

describe("a security key under a signing policy", () => {
  test("each decision carries its own signature with a touch, and no challenge is signed", async () => {
    await signingPolicy();
    const { codes, first, second, side } = await proposedAnswers(repo);

    const result = await acceptWithKey(codes);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stderr).toContain("\n\n  Touch your security key 2 times, once to sign each decision.\n");
    expect(signed().map(({ namespace }) => namespace)).toEqual([NAMESPACE, NAMESPACE]);
    expect(signaturesOf(recordIn(repo.root, first))).toHaveLength(1);
    expect(signaturesOf(recordIn(side, second))).toHaveLength(1);
  });

  test("commands to trust beside a signed decision need one challenge and one signature", async () => {
    await signingPolicy();
    const id = await featureTask(repo, featureContract(), { start: true });
    widenScope(repo, id);
    const contract = await propose(repo, id, "--contract", "--reason", REASON);
    const { agents } = JSON.parse(COMMANDS) as { agents: object };
    const config = JSON.parse(repo.read(".ari/config.json")) as object;
    repo.write(".ari/config.json", JSON.stringify({ ...config, agents }));
    const trust = await codeOf(repo, "config", null, UNTRUSTED);

    const result = await acceptWithKey([contract, trust], TOUCHED, UNTRUSTED);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stderr).toContain(
      "\n\n  Touch your security key 2 times: once to confirm these 2 decisions, then once to sign one decision.\n",
    );
    expect(signed().map(({ namespace }) => namespace)).toEqual([PRESENCE_NAMESPACE, NAMESPACE]);
    expect(trustFiles(repo)).not.toEqual([]);
    expect(signaturesOf(taskRecord(repo, id))).toHaveLength(1);
  });

  test("Touch ID or a key press names the touches that the signatures of a repository's own key still need", async () => {
    const fixture = await signingPolicy();
    await repo.git("config", "--global", "--unset", "user.signingkey");
    await repo.git("config", "user.signingkey", fixture.keyPath);
    const { codes, first, second, side } = await proposedAnswers(repo);

    const both = await acceptOverPipes(repo, codes);
    await okIn(repo, side, ["task", second, "--block", "Which markup?"]);
    const alone = await ari(repo, ["approve", second, "--answer", "Plain"], { cwd: side });

    expect(both.exitCode, both.stderr).toBe(0);
    expect(both.stderr).toContain(
      "\n\n  Confirm these 2 decisions with Touch ID, then touch your security key 2 times to sign.\n",
    );
    expect(alone.exitCode, alone.stderr).toBe(0);
    expect(alone.stderr).toContain("  Record this answer? Then touch your security key once to sign. [y/N] ");
    expect(signaturesOf(recordIn(repo.root, first))).toHaveLength(1);
    expect(signaturesOf(recordIn(side, second))).toHaveLength(2);
  });

  test("a key that refuses the second signature leaves the first decision recorded and reported", async () => {
    const { program } = await signingPolicy();
    const { codes, first, second, side } = await proposedAnswers(repo);
    await signerThat(repo, SECOND_TURN, refusal(), program);

    const result = await acceptWithKey(codes);

    expect(result.exitCode).toBe(1);
    expect(reported(result).map(({ outcome, task }) => [task, outcome])).toEqual([
      [first, "recorded"],
      [second, "failed"],
    ]);
    expect(reported(result)[1]?.error?.message).toContain(SIGNER_REFUSED);
    expect(reported(result)[1]?.error?.message).not.toContain("nothing was recorded");
    expect([recordIn(repo.root, first).status, recordIn(side, second).status]).toEqual(["active", "blocked"]);
  });

  test("a second signature without a touch is refused, and the report says that this decision was not recorded", async () => {
    const { program } = await signingPolicy();
    const { codes } = await proposedAnswers(repo);
    await signerThat(repo, SECOND_TURN, `export ${SK_FLAGS_VARIABLE}=${UNTOUCHED}`, program);

    const result = await acceptWithKey(codes);

    const [recorded, refused] = reported(result);
    expect(recorded?.outcome).toBe("recorded");
    expect(refused?.error?._tag).toBe("ApprovePresenceMissing");
    expect(refused?.error?.message).toContain("this decision was not recorded");
  });
});
