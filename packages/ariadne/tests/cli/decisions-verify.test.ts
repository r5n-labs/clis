import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari, ariJson, cliEnv, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import {
  allowSigners,
  approveDesign,
  DESIGN,
  designPath,
  entryAt,
  expectDecided,
  FLOW_TIMEOUT_MS,
  finishSigned,
  forgeApproval,
  forgeSignedApproval,
  makeKey,
  REVIEW,
  requireSigning,
  SIGNER,
  SIGNERS_PATH,
  sdlcTask,
  signaturesOf,
  signerLine,
  signingKey,
  signingRepo,
  signWith,
  type TestKey,
} from "../helpers/signing";
import { contractText } from "../helpers/tasks";
import {
  DONE_FILE,
  entryOf,
  rewriteRecord,
  SEED,
  short,
  sourceTask,
  type Verified,
  verifyFailure,
  verifyIn,
  withOrigin,
} from "../helpers/verify";
import { APPROVER, LONG_DESIGN, recordOf } from "../helpers/verify-forge";

const BASE_BRANCH = "main";
const REASON = "Freeze the contract again";
const NOT_SIGNED = "the approval is not signed";
const SUCCESSOR = "successor@example.test";
const EXECUTABLE_MODE = 0o755;

const repo = perTestRepo(() => seededRepo(SEED));

function olderVerifier(real: string): string {
  return [
    "#!/bin/sh",
    'for argument in "$@"; do',
    '  case "$argument" in',
    "    -Overify-time=*Z) echo 'Invalid \"verify-time\" option' >&2; exit 255 ;;",
    '    -Overify-time=*) [ "$TZ" = UTC ] || { echo "verify-time is read in the local time zone" >&2; exit 255; } ;;',
    "  esac",
    "done",
    `exec '${real}' "$@"`,
    "",
  ].join("\n");
}

function decision(id: string, at: string, stage = DESIGN): string {
  return `the stage decision of "${id}" at ${at} (stage ${stage})`;
}

function notListed(): string {
  return "whom .ari/allowed_signers at HEAD no longer lists";
}

function approvalAt(id: string, stage: string): string {
  const approval = recordOf(repo, id).approvals.find((candidate) => candidate.stage === stage);
  if (approval === undefined) throw new Error(`${id} has no approval of stage ${stage}`);
  return approval.at;
}

async function onFeatureBranch(): Promise<void> {
  await signingRepo(repo);
  await repo.commitAll("require signed decisions");
  await repo.git("checkout", "--quiet", "-b", "feature");
}

async function upstreamSignedByNewKey(first: TestKey): Promise<string> {
  await repo.git("checkout", "--quiet", "main");
  const second = await makeKey(repo, "rotated");
  allowSigners(repo, [signerLine(first), signerLine(second)]);
  await repo.commitAll("list the person's new key");
  await signingKey(repo, second);
  const id = await sdlcTask(repo);
  await finishSigned(repo, id);
  await repo.commitAll(`finish ${id}`);
  await repo.git("push", "--quiet", "origin", "main");
  await repo.git("checkout", "--quiet", "feature");
  await repo.git("merge", "--quiet", "--no-edit", "origin/main");
  return id;
}

describe("ari verify --base with decisions.signing required at <ref>", () => {
  test(
    "fails an unsigned approval, one signed by an unlisted key and a signature taken from another task",
    async () => {
      await onFeatureBranch();
      const first = await sdlcTask(repo);
      await finishSigned(repo, first);
      await repo.commitAll(`finish ${first}`);
      const second = await sdlcTask(repo);
      await approveDesign(repo, second);
      const genuine = approvalAt(second, DESIGN);
      rewriteRecord(repo.root, second, (record) => {
        record.signatures = [entryAt(recordOf(repo, first), 0)];
      });
      const unlisted = await forgeSignedApproval(repo, second, await makeKey(repo, "forger"));
      const unsigned = await forgeApproval(repo, second);
      await repo.commitAll(`forge ${second}`);

      const verified = await verifyIn(repo, ["--base", BASE_BRANCH]);
      const problems = entryOf(verified.report, second).problems;

      expect(verified.exitCode).toBe(1);
      expect(verified.report.failed).toEqual([second]);
      expect(problems).toContainEqual(
        expect.stringContaining(`${decision(second, genuine)} does not match the signed payload: `),
      );
      expect(problems).toContainEqual(
        expect.stringContaining(
          `${decision(second, unlisted.at)} carries a signature that does not verify against .ari/allowed_signers at ${BASE_BRANCH}: `,
        ),
      );
      expect(problems).toContain(
        `${decision(second, unsigned.at)} carries no signature, but decisions.signing is required at ${BASE_BRANCH}`,
      );
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "reads the allowed signers from <ref>, so a key added on the branch does not help, and names the change",
    async () => {
      await onFeatureBranch();
      const forger = await makeKey(repo, "forger");
      allowSigners(repo, [repo.read(SIGNERS_PATH).trim(), signerLine(forger)]);
      const id = await sdlcTask(repo);
      repo.write(designPath(id), LONG_DESIGN);
      const entry = await forgeSignedApproval(repo, id, forger);
      await repo.commitAll(`forge ${id}`);

      const verified = await verifyIn(repo, ["--base", BASE_BRANCH]);
      const text = await ari(repo, ["verify", "--base", BASE_BRANCH]);
      const added = `added ${SIGNER} ssh-ed25519 ${forger.fingerprint}`;

      expect(verified.exitCode).toBe(1);
      expect(entryOf(verified.report, id).problems).toContainEqual(
        expect.stringContaining(`${decision(id, entry.at)} carries a signature that does not verify`),
      );
      expect(verified.report.configChanges).toContainEqual({ details: [added], path: SIGNERS_PATH });
      expect(text.stdout).toContain(`configuration changed: ${SIGNERS_PATH}\n  ${added}`);
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "passes decisions that the fork held and attests which approvals carry a signature",
    async () => {
      const id = await sdlcTask(repo);
      await approveDesign(repo, id);
      await expectOk(repo, ["done"]);
      await repo.commitAll(`design ${id}`);
      await onFeatureBranch();
      repo.write(DONE_FILE, "done\n");
      await expectOk(repo, ["done"]);
      await expectDecided(repo, ["approve", id]);
      await expectOk(repo, ["done"]);
      await repo.commitAll(`finish ${id}`);

      const verified = await verifyIn(repo, ["--base", BASE_BRANCH]);
      const entry = entryOf(verified.report, id);

      expect(verified.exitCode).toBe(0);
      expect(entry.problems).toEqual([]);
      expect(entry.attested).toContainEqual({
        gate: "approval",
        reason: `approved by ${APPROVER} at ${approvalAt(id, DESIGN)}; ${NOT_SIGNED}`,
        stage: DESIGN,
      });
      expect(entry.attested).toContainEqual({
        gate: "review",
        reason: `approved by ${APPROVER} at ${approvalAt(id, REVIEW)}; signed by ${SIGNER}`,
        stage: REVIEW,
      });
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "checks a contract change accepted before the start, which ari done leaves to CI",
    async () => {
      await onFeatureBranch();
      const created = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", "Finish the source"]);
      const { id } = created;
      repo.write(created.contractPath, contractText(sourceTask({ pack: "sdlc" })));
      await repo.commitAll(`contract ${id}`);
      await expectOk(repo, ["task", id, "--ready"]);
      requireSigning(repo, "off");
      await expectOk(repo, ["approve", id, "--contract", "--reason", REASON]);
      requireSigning(repo);
      await expectOk(repo, ["task", id, "--start"]);
      await approveDesign(repo, id);
      const done = await ari(repo, ["done"]);
      await repo.commitAll(`design ${id}`);
      const amended = recordOf(repo, id).history.find((event) => event.type === "amended");

      const verified = await verifyIn(repo, ["--base", BASE_BRANCH]);

      expect(done.exitCode).toBe(0);
      expect(verified.exitCode).toBe(1);
      expect(entryOf(verified.report, id).problems).toContain(
        `the contract decision of "${id}" at ${amended?.at} carries no signature, but decisions.signing is required at ${BASE_BRANCH}`,
      );
    },
    FLOW_TIMEOUT_MS,
  );

  test("applies the rules of --base to the unpushed range with the policy of its fork", async () => {
    await signingRepo(repo);
    const fork = await repo.commitAll("require signed decisions");
    await withOrigin(repo);
    const id = await sdlcTask(repo);
    repo.write(designPath(id), LONG_DESIGN);
    const approval = await forgeApproval(repo, id);
    await repo.commitAll(`forge ${id}`);

    const verified = await verifyIn(repo, []);

    expect(verified.exitCode).toBe(1);
    expect(entryOf(verified.report, id).problems).toContain(
      `${decision(id, approval.at)} carries no signature, but decisions.signing is required at ${short(fork)}`,
    );
  });

  test("passes a branch that merged pushed upstream work signed by a key that upstream listed later", async () => {
    const first = await signingRepo(repo);
    await repo.commitAll("require signed decisions");
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "feature");
    repo.write("notes/feature.txt", "feature work\n");
    await repo.commitAll("feature work");
    await upstreamSignedByNewKey(first);

    const local = await verifyIn(repo, []);

    expect((await verifyIn(repo, ["--base", "origin/main"])).exitCode).toBe(0);
    expect(local.report.tasks).toEqual([]);
    expect(local.exitCode).toBe(0);
  });

  test("passes a pushed branch that merged upstream work signed by a key that upstream listed later", async () => {
    const first = await signingRepo(repo);
    await repo.commitAll("require signed decisions");
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "feature");
    repo.write("notes/feature.txt", "feature work\n");
    await repo.commitAll("feature work");
    await repo.git("push", "--quiet", "origin", "feature");
    const id = await upstreamSignedByNewKey(first);

    const local = await verifyIn(repo, []);

    expect(local.report.tasks.map((task) => [task.task, task.ok, task.problems])).toEqual([[id, true, []]]);
    expect(local.exitCode).toBe(0);
  });

  test("fails with DecisionVerifierUnavailable when ssh-keygen is only on a relative PATH entry", async () => {
    await onFeatureBranch();
    const id = await sdlcTask(repo);
    await approveDesign(repo, id);
    await repo.commitAll(`design ${id}`);
    const tools = join(repo.parent, "tools");
    const fake = join(repo.parent, "fake");
    mkdirSync(tools);
    mkdirSync(fake);
    for (const program of ["git", "sh"]) symlinkSync(Bun.which(program) ?? program, join(tools, program));
    writeFileSync(join(fake, "ssh-keygen"), "#!/bin/sh\nexit 0\n");
    chmodSync(join(fake, "ssh-keygen"), EXECUTABLE_MODE);

    const result = await ari(repo, ["verify", "--base", BASE_BRANCH, "--json"], { env: { PATH: `../fake:${tools}` } });
    const error = (JSON.parse(result.stdout) as { error: { _tag: string; message: string } }).error;

    expect(result.exitCode).toBe(1);
    expect(error._tag).toBe("DecisionVerifierUnavailable");
    expect(error.message).toContain("ssh-keygen is not on an absolute PATH entry");
  });

  test("fails with VerifyRefConfigInvalid when decisions.signing at <ref> does not parse", async () => {
    editConfig(repo, (config) => {
      config.decisions = { signing: "always" };
    });
    await repo.commitAll("an unreadable policy");
    await repo.git("checkout", "--quiet", "-b", "feature");
    requireSigning(repo);
    await repo.commitAll("a readable policy");

    const failed = await verifyFailure(repo, ["--base", BASE_BRANCH]);

    expect(failed.exitCode).toBe(1);
    expect(failed.error._tag).toBe("VerifyRefConfigInvalid");
    expect(failed.error.message).toContain("decisions.signing");
  });
});

describe("ari verify --all on signed decisions", () => {
  test(
    "fails a listed signer's broken signature, attests an unlisted one, and --base trusts nothing it lacks",
    async () => {
      await repo.git("checkout", "--quiet", "-b", "feature");
      const key = await signingRepo(repo);
      await repo.commitAll("turn signed decisions on");
      const id = await sdlcTask(repo);
      await finishSigned(repo, id, async () => {
        const broken = await signWith(repo, key, "another decision\n");
        rewriteRecord(repo.root, id, (record) => {
          const [design, ...rest] = record.signatures ?? [];
          if (design !== undefined) record.signatures = [{ ...design, signature: broken }, ...rest];
        });
      });
      await repo.commitAll(`finish ${id}`);
      const designAt = approvalAt(id, DESIGN);
      const reviewAt = approvalAt(id, REVIEW);

      const ranged = await verifyIn(repo, ["--base", BASE_BRANCH]);
      const listed = await verifyIn(repo, ["--all"]);
      allowSigners(repo, [signerLine(await makeKey(repo, "successor"), SUCCESSOR)]);
      await repo.commitAll("replace the signer");
      const rotated = await verifyIn(repo, ["--all"]);

      expect(ranged.exitCode).toBe(0);
      expect(entryOf(ranged.report, id).attested).toContainEqual({
        gate: "review",
        reason: `approved by ${APPROVER} at ${reviewAt}; ${NOT_SIGNED}`,
        stage: REVIEW,
      });
      expect(listed.exitCode).toBe(1);
      expect(entryOf(listed.report, id).problems).toContainEqual(
        expect.stringContaining(
          `${decision(id, designAt)} carries a signature that does not verify against .ari/allowed_signers at HEAD: `,
        ),
      );
      expect(entryOf(listed.report, id).attested).toContainEqual({
        gate: "review",
        reason: `approved by ${APPROVER} at ${reviewAt}; signed by ${SIGNER}`,
        stage: REVIEW,
      });
      expect(rotated.exitCode).toBe(0);
      expect(entryOf(rotated.report, id).attested).toContainEqual({
        gate: "review",
        reason: `approved by ${APPROVER} at ${reviewAt}; signed by ${SIGNER}, ${notListed()}`,
        stage: REVIEW,
      });
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "fails a signature by a key that HEAD's file does not list for a signer it still lists",
    async () => {
      await signingRepo(repo);
      await repo.commitAll("require signed decisions");
      const forger = await makeKey(repo, "forger");
      const id = await sdlcTask(repo);
      await finishSigned(repo, id);
      const [design, ...rest] = signaturesOf(recordOf(repo, id));
      if (design === undefined) throw new Error(`${id} has no signed design approval`);
      const forged = await signWith(repo, forger, design.payload);
      rewriteRecord(repo.root, id, (record) => {
        record.signatures = [{ ...design, signature: forged }, ...rest];
      });
      await repo.commitAll(`finish ${id} with a forged signature`);

      const verified = await verifyIn(repo, ["--all"]);

      expect(verified.exitCode).toBe(1);
      expect(entryOf(verified.report, id).problems).toContainEqual(
        expect.stringContaining(
          `${decision(id, design.at)} carries a signature that does not verify against .ari/allowed_signers at HEAD: `,
        ),
      );
      expect(entryOf(verified.report, id).attested).not.toContainEqual(
        expect.objectContaining({ reason: expect.stringContaining(notListed()) }),
      );
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "passes the decision's time in UTC to an OpenSSH 8.9 ssh-keygen, which reads no Z suffix",
    async () => {
      await signingRepo(repo);
      await repo.commitAll("require signed decisions");
      const id = await sdlcTask(repo);
      await finishSigned(repo, id);
      await repo.commitAll(`finish ${id}`);
      const wrapper = join(repo.parent, "openssh-8.9");
      mkdirSync(wrapper);
      writeFileSync(join(wrapper, "ssh-keygen"), olderVerifier(Bun.which("ssh-keygen") ?? "ssh-keygen"));
      chmodSync(join(wrapper, "ssh-keygen"), EXECUTABLE_MODE);

      const verified = await ari(repo, ["verify", "--all", "--json"], {
        env: { PATH: `${wrapper}:${cliEnv(repo).PATH}` },
      });
      const report = JSON.parse(verified.stdout) as Verified["report"];

      expect(entryOf(report, id).problems).toEqual([]);
      expect(entryOf(report, id).attested).toContainEqual({
        gate: "review",
        reason: `approved by ${APPROVER} at ${approvalAt(id, REVIEW)}; signed by ${SIGNER}`,
        stage: REVIEW,
      });
      expect(verified.exitCode).toBe(0);
    },
    FLOW_TIMEOUT_MS,
  );
});

describe("a done task that the fork held", () => {
  test(
    "fails a branch that strips the signatures from its record",
    async () => {
      await signingRepo(repo);
      await repo.commitAll("require signed decisions");
      const id = await sdlcTask(repo);
      await finishSigned(repo, id);
      await repo.commitAll(`finish ${id}`);
      await repo.git("checkout", "--quiet", "-b", "feature");
      rewriteRecord(repo.root, id, (record) => {
        delete record.signatures;
      });
      await repo.commitAll(`strip the signatures of ${id}`);

      const verified = await verifyIn(repo, ["--base", BASE_BRANCH]);

      expect(verified.exitCode).toBe(1);
      expect(entryOf(verified.report, id).problems).toContainEqual(
        expect.stringMatching(/^the record changed after the task finished in [0-9a-f]+: signatures; /),
      );
    },
    FLOW_TIMEOUT_MS,
  );
});
