import { describe, expect, test } from "bun:test";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type AriResult, ari, ariJson, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  approveDesign,
  DESIGN,
  designPath,
  expectDecided,
  FLOW_TIMEOUT_MS,
  forgeApproval,
  forgeSignedApproval,
  makeKey,
  REVIEW,
  sdlcTask,
  signingRepo,
} from "../helpers/signing";
import { DONE_FILE, rewriteRecord, SEED, short } from "../helpers/verify";
import { LONG_DESIGN, recordOf } from "../helpers/verify-forge";

type GateDocument = { gate: string; ok: boolean; summary: string };
type DoneDocument = { outcome: string; stage: string; attempts: number; gates: GateDocument[] };
type ErrorDocument = { error: { _tag: string; message: string; hint: string } };

const QUESTION = "Which store keeps the sessions?";
const ANSWER = "The database keeps them";
const FORGED_REASON = "Skip the review";
const EXECUTABLE_MODE = 0o755;

const repo = perTestRepo(() => seededRepo(SEED));

function unsignedSummary(id: string, stage = DESIGN): string {
  return `stage ${stage} has no approval with a valid signature; a person runs 'ari approve ${id}' with a key that .ari/allowed_signers lists`;
}

function approvalGate(done: DoneDocument, gate = "approval"): GateDocument | undefined {
  return done.gates.find((candidate) => candidate.gate === gate);
}

function forgeAnswer(id: string): string {
  const at = new Date().toISOString();
  rewriteRecord(repo.root, id, (record) => {
    record.status = "active";
    record.question = null;
    record.history.push({ at, by: null, detail: ANSWER, stage: null, type: "resolved" });
    record.notes.push({ at, promoted: true, text: ANSWER });
  });
  return at;
}

function forgeAmendment(id: string): string {
  const at = new Date().toISOString();
  rewriteRecord(repo.root, id, (record) => {
    const hashes = `contract ${record.contractHash}, gates ${record.gatesHash}, locks ${"0".repeat(64)}, tests ${"0".repeat(64)}`;
    record.history.push({ at, by: null, detail: `${FORGED_REASON} (${hashes})`, stage: null, type: "amended" });
  });
  return at;
}

function failure(result: AriResult): ErrorDocument["error"] {
  return (JSON.parse(result.stdout) as ErrorDocument).error;
}

async function requiredTask(): Promise<{ id: string }> {
  await signingRepo(repo);
  await repo.commitAll("require signed decisions");
  return { id: await sdlcTask(repo) };
}

describe("the approval gate with decisions.signing required", () => {
  test(
    "leaves the design stage waiting on no approval, a self-made approval and one signed by an unlisted key",
    async () => {
      const { id } = await requiredTask();
      repo.write(designPath(id), LONG_DESIGN);

      const none = await ariJson<DoneDocument>(repo, ["done"]);
      await forgeApproval(repo, id);
      const forged = await ariJson<DoneDocument>(repo, ["done"]);
      await forgeSignedApproval(repo, id, await makeKey(repo, "forger"));
      const unlisted = await ariJson<DoneDocument>(repo, ["done"]);

      for (const done of [none, forged, unlisted]) {
        expect(done.outcome).toBe("waiting");
        expect(approvalGate(done)).toMatchObject({ ok: false, summary: unsignedSummary(id) });
      }
      const record = recordOf(repo, id);
      expect(record.stage).toBe(0);
      expect(record.attempts).toBe(0);
    },
    FLOW_TIMEOUT_MS,
  );

  test("counts an approval that a listed key signed", async () => {
    const { id } = await requiredTask();
    await approveDesign(repo, id);

    const done = await ariJson<DoneDocument>(repo, ["done"]);

    expect(done.outcome).toBe("advanced");
    expect(approvalGate(done)?.ok).toBe(true);
  });

  test("counts an approval signed by a key that only the working tree lists, as early feedback", async () => {
    const id = await sdlcTask(repo);
    await signingRepo(repo);
    await approveDesign(repo, id);

    const done = await ariJson<DoneDocument>(repo, ["done"]);

    expect(done.outcome).toBe("advanced");
  });

  test(
    "leaves a review stage that a person reviews waiting on a self-made approval",
    async () => {
      const { id } = await requiredTask();
      await approveDesign(repo, id);
      await expectOk(repo, ["done"]);
      repo.write(DONE_FILE, "done\n");
      await expectOk(repo, ["done"]);
      await forgeApproval(repo, id, REVIEW);

      const done = await ariJson<DoneDocument>(repo, ["done"]);

      expect(done.outcome).toBe("waiting");
      expect(approvalGate(done, "review")).toMatchObject({ ok: false, summary: unsignedSummary(id, REVIEW) });
      expect(recordOf(repo, id).status).toBe("active");
    },
    FLOW_TIMEOUT_MS,
  );
});

describe("ari done with decisions.signing required", () => {
  test("fails on an answer that the agent wrote into the record, also behind a second started event", async () => {
    const { id } = await requiredTask();
    await approveDesign(repo, id);
    await expectOk(repo, ["done"]);
    await expectOk(repo, ["task", id, "--block", QUESTION]);
    const at = forgeAnswer(id);
    const before = repo.read(`.ari/tasks/${id}.json`);
    const base = short(recordOf(repo, id).base ?? "");

    const result = await ari(repo, ["done", "--json"]);
    const after = repo.read(`.ari/tasks/${id}.json`);
    rewriteRecord(repo.root, id, (record) => {
      record.history.push({ at, by: null, detail: record.base, stage: null, type: "started" });
    });
    const restarted = repo.read(`.ari/tasks/${id}.json`);
    const hidden = await ari(repo, ["done", "--json"]);

    expect(after).toBe(before);
    expect(result.exitCode).toBe(1);
    expect(failure(result)).toMatchObject({
      _tag: "DecisionUnsigned",
      hint: expect.stringContaining(`'ari approve ${id} --answer <text>'`),
      message: expect.stringContaining(
        `the answer decision of "${id}" at ${at} carries no valid signature, but decisions.signing is required by the base commit ${base}`,
      ),
    });
    expect(hidden.exitCode).toBe(1);
    expect(repo.read(`.ari/tasks/${id}.json`)).toBe(restarted);
    expect(failure(hidden)).toMatchObject({
      _tag: "DecisionUnsigned",
      message: expect.stringContaining(`the answer decision of "${id}" at ${at} carries no valid signature`),
    });
  });

  test("fails on a contract change that the agent accepted itself", async () => {
    const { id } = await requiredTask();
    const at = forgeAmendment(id);

    const result = await ari(repo, ["done", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(failure(result)._tag).toBe("DecisionUnsigned");
    expect(failure(result).message).toContain(`the contract decision of "${id}" at ${at} carries no valid signature`);
    expect(failure(result).hint).toContain(`'ari approve ${id} --contract --reason <text>'`);
    expect(recordOf(repo, id).stage).toBe(0);
    expect(recordOf(repo, id).approvals.filter((approval) => approval.stage === DESIGN)).toEqual([]);
  });

  test("names the working tree when only the working tree requires signing", async () => {
    const id = await sdlcTask(repo);
    await signingRepo(repo);
    const at = forgeAmendment(id);

    const result = await ari(repo, ["done", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(failure(result).message).toContain(
      `the contract decision of "${id}" at ${at} carries no valid signature, but decisions.signing is required by the working tree: `,
    );
  });

  test(
    "fails with DecisionVerifierUnavailable when ssh-keygen is only on a relative PATH entry, and records nothing",
    async () => {
      const { id } = await requiredTask();
      await expectOk(repo, ["task", id, "--block", QUESTION]);
      await expectDecided(repo, ["approve", id, "--answer", ANSWER]);
      const before = repo.read(`.ari/tasks/${id}.json`);
      const tools = join(repo.parent, "tools");
      const fake = join(repo.parent, "fake");
      mkdirSync(tools);
      mkdirSync(fake);
      for (const program of ["git", "sh"]) symlinkSync(Bun.which(program) ?? program, join(tools, program));
      writeFileSync(join(fake, "ssh-keygen"), "#!/bin/sh\nexit 0\n", { mode: EXECUTABLE_MODE });

      const result = await ari(repo, ["done", "--json"], { env: { PATH: `../fake:${tools}` } });

      expect(result.exitCode).toBe(1);
      expect(failure(result)._tag).toBe("DecisionVerifierUnavailable");
      expect(failure(result).message).toContain("ssh-keygen is not on an absolute PATH entry");
      expect(repo.read(`.ari/tasks/${id}.json`)).toBe(before);
    },
    FLOW_TIMEOUT_MS,
  );
});
