import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { hashContract } from "../../src/domain/contract";
import { frozenDigest } from "../../src/domain/record";
import type { TaskRecord } from "../../src/domain/types";
import type { TaskVerification } from "../../src/services/verify";
import { type AriResult, ari, ariJson, ariWithoutTerminal, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { expectDecided, FLOW_TIMEOUT_MS, signingRepo } from "../helpers/signing";
import { type CheckFields, type ContractFields, contractText } from "../helpers/tasks";
import {
  CHECK,
  CONTRACT_CHANGED,
  changedAfterFinish,
  contractPath,
  counterLines,
  countingCheck,
  DONE_FILE,
  entryOf,
  findingsOf,
  finishedAround,
  finishedTask,
  LOCKED_FILE,
  recordPath,
  rewriteRecord,
  SEED,
  sourceTask,
  verifyIn,
} from "../helpers/verify";
import { recordOf } from "../helpers/verify-forge";

type Failure = { error: { _tag: string; message: string; hint: string } };

const PINNED = "docs/readme.md";
const REASON = "Later work rewrote the pinned file";
const FOLLOW_UP = `ari task --new "<title>"`;
const DONE_LIMIT = "a done task's accepted change alters only its checks, invariants and criteria";
const MISSING = "test -f src/missing.txt";
const BASE_BRANCH = "main";
const FORGED_AT = "2026-12-01T00:00:00.000Z";
const SETTLE_PACK = ".ari/packs/settle.yaml";

const repo = perTestRepo(() => seededRepo(SEED));

function pinnedTask(overrides: Partial<ContractFields> = {}): ContractFields {
  return sourceTask({
    checks: { pinned: { run: `grep -qx '# Docs' ${PINNED}` }, works: { run: CHECK } },
    criteria: [{ checks: ["works", "pinned"], id: "AC-1", text: "The change is done and the docs keep their title" }],
    ...overrides,
  });
}

function changeChecks(id: string, pinned: CheckFields, overrides: Partial<ContractFields> = {}): string {
  const text = contractText(pinnedTask({ checks: { pinned, works: { run: CHECK } }, ...overrides }));
  repo.write(contractPath(id), text);
  return text;
}

function accept(id: string, ...extra: string[]): Promise<AriResult> {
  return ari(repo, ["approve", id, "--contract", "--reason", REASON, ...extra, "--json"]);
}

function failure(result: AriResult): Failure["error"] {
  expect(result.exitCode).toBe(1);
  return (JSON.parse(result.stdout) as Failure).error;
}

function checksGate(entry: TaskVerification): TaskVerification["gates"][number] | undefined {
  return entry.gates.find((gate) => gate.gate === "checks");
}

async function staleTask(): Promise<{ before: string; id: string; finish: string }> {
  const before = await repo.git("rev-parse", "HEAD");
  const { finish, id } = await finishedTask(repo, pinnedTask());
  repo.write(PINNED, "# Documentation\n");
  await repo.commitAll("later work rewrites the pinned file");
  return { before, finish, id };
}

describe("ari approve <id> --contract on a done task", () => {
  test("accepts a changed check, keeps the task done, and verify passes in local, --base and --all modes", async () => {
    const { before, id } = await staleTask();
    const stale = await verifyIn(repo, ["--base", before]);
    expect(stale.exitCode).toBe(1);
    expect(checksGate(entryOf(stale.report, id))?.details).toEqual(["pinned should pass but exited with 1"]);
    const counter = join(repo.parent, "pinned-runs");
    const text = changeChecks(id, { run: countingCheck(counter, `grep -qx '# Documentation' ${PINNED}`) });
    const frozen = recordOf(repo, id);

    const accepted = await ariJson<Record<string, unknown>>(repo, ["approve", id, "--contract", "--reason", REASON]);

    expect(accepted).toEqual({ base: frozen.base, id, reason: REASON, status: "done" });
    const record = recordOf(repo, id);
    const digests = `gates ${frozen.gatesHash}, locks ${frozenDigest(frozen.lockHashes)}, tests ${frozenDigest(frozen.stageTestHashes)}`;
    expect(record.history.at(-1)).toEqual({
      at: expect.any(String),
      by: null,
      detail: `${REASON} (contract ${hashContract(text)}, ${digests})`,
      stage: null,
      type: "amended",
    });
    expect(record.contractHash).toBe(hashContract(text));
    expect({ ...record, contractHash: frozen.contractHash, history: frozen.history }).toEqual(frozen);

    const local = await verifyIn(repo, []);
    expect([local.exitCode, findingsOf(entryOf(local.report, id))]).toEqual([0, []]);
    await repo.commitAll("accept the changed check");
    for (const mode of [["--base", before], ["--all"]]) {
      const runs = counterLines(counter);
      const { exitCode, report } = await verifyIn(repo, mode);
      const entry = entryOf(report, id);
      expect([exitCode, findingsOf(entry)], mode.join(" ")).toEqual([0, []]);
      expect(checksGate(entry), mode.join(" ")).toMatchObject({ current: true, ok: true });
      expect(entry.attested.map((attested) => attested.reason).join("\n"), mode.join(" ")).toContain(
        "its checks and invariants are judged against the accepted contract",
      );
      expect(counterLines(counter), mode.join(" ")).toBe(runs + 1);
    }
  });

  test("an accepted check that fails still fails verify with its own failure", async () => {
    const { before, id } = await staleTask();
    changeChecks(id, { run: MISSING });
    await expectOk(repo, ["approve", id, "--contract", "--reason", REASON]);
    await repo.commitAll("accept a check that fails");

    for (const mode of [["--base", before], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      const entry = entryOf(report, id);
      expect([exitCode, entry.problems], mode.join(" ")).toEqual([1, []]);
      expect(checksGate(entry), mode.join(" ")).toMatchObject({
        current: false,
        details: ["pinned should pass but exited with 1"],
        ok: false,
        recorded: true,
      });
      expect(
        checksGate(entry)?.failing?.map((run) => run.command),
        mode.join(" "),
      ).toEqual([MISSING]);
    }
  });

  test("re-runs the accepted checks of a pack whose last stage has no checks gate", async () => {
    repo.write(
      SETTLE_PACK,
      [
        "name: settle",
        "stages:",
        "  - name: build",
        "    instruction: Build it.",
        "    gates:",
        "      - { kind: checks, select: all, expect: pass }",
        "      - { kind: scope }",
        "  - name: settle",
        "    instruction: Settle it.",
        "    gates:",
        "      - { kind: invariants }",
        "      - { kind: scope }",
        "",
      ].join("\n"),
    );
    await repo.commitAll("a pack whose last stage runs no check");
    const fields = pinnedTask({ invariants: ["true"], pack: "settle" });
    const id = await startedTask(repo, fields);
    repo.write(DONE_FILE, "done\n");
    await expectOk(repo, ["done"]);
    await expectOk(repo, ["done"]);
    await repo.commitAll("finish the task");
    changeChecks(id, { run: MISSING }, { invariants: ["true"], pack: "settle" });
    await expectOk(repo, ["approve", id, "--contract", "--reason", REASON]);
    await repo.commitAll("accept a check that fails");

    const { exitCode, report } = await verifyIn(repo, ["--all"]);

    expect(exitCode).toBe(1);
    expect(checksGate(entryOf(report, id))).toMatchObject({
      current: false,
      details: ["pinned should pass but exited with 1"],
      recorded: true,
    });
  });

  test.each<[string, Partial<ContractFields>, (text: string) => string]>([
    ["scope", { scope: ["src/**", "docs/**"] }, (text) => text],
    ["lock", { lock: [LOCKED_FILE] }, (text) => text],
    ["pack", { pack: "sdlc" }, (text) => text],
    ["depends", { depends: ["another-task"] }, (text) => text],
    ["title", { title: "Finish the source differently" }, (text) => text],
    ["budget", { budget: { attempts: 5 } }, (text) => text],
    ["body", {}, (text) => `${text}It also rewrites the release notes.\n`],
  ])("refuses a change of %s, records nothing and points to a follow-up task", async (field, overrides, edit) => {
    const { id } = await finishedTask(repo, pinnedTask());
    const record = repo.read(recordPath(id));
    repo.write(contractPath(id), edit(changeChecks(id, { run: `test -f ${PINNED}` }, overrides)));

    const refused = failure(await accept(id));

    expect(refused).toMatchObject({
      _tag: "DoneContractChangeRefused",
      message: `Task "${id}" is done, so an accepted change may alter only its checks, invariants and criteria, but this one also changes ${field}`,
    });
    expect(refused.hint).toContain(FOLLOW_UP);
    expect(repo.read(recordPath(id))).toBe(record);
  });

  test("refuses an unchanged contract, --onto, a criterion without its check and an uncommitted frozen contract", async () => {
    const { id } = await finishedTask(repo, pinnedTask());
    const record = repo.read(recordPath(id));

    const unchanged = failure(await accept(id));
    expect(unchanged._tag).toBe("DoneContractUnchanged");
    expect(unchanged.hint).toContain(FOLLOW_UP);
    const moved = failure(await accept(id, "--onto", BASE_BRANCH));
    expect(moved.message).toBe(`Task "${id}" is done; only an active or blocked task has a base to move`);
    expect(moved.hint).toContain(FOLLOW_UP);
    changeChecks(
      id,
      { run: `test -f ${PINNED}` },
      { criteria: [{ checks: ["works", "gone"], id: "AC-1", text: "The change is done" }] },
    );
    expect(failure(await accept(id)).message).toContain('criterion AC-1 names unknown check "gone"');
    expect(repo.read(recordPath(id))).toBe(record);

    const fresh = await startedTask(repo, pinnedTask({ title: "Finish more source" }));
    repo.write(
      contractPath(fresh),
      contractText(pinnedTask({ scope: ["src/**", "lib/**"], title: "Finish more source" })),
    );
    await expectOk(repo, ["approve", fresh, "--contract", "--reason", "Widen it before the work"]);
    repo.write("src/more.txt", "more\n");
    await expectOk(repo, ["done"]);
    const checks = { pinned: { run: `test -f ${PINNED}` }, works: { run: CHECK } };
    repo.write(
      contractPath(fresh),
      contractText(pinnedTask({ checks, scope: ["src/**", "lib/**"], title: "Finish more source" })),
    );
    const uncommitted = failure(await accept(fresh));
    expect(uncommitted._tag).toBe("DoneContractNotCommitted");
    expect(uncommitted.hint).toContain(FOLLOW_UP);
  });

  test("still needs a terminal and a y", async () => {
    const { id } = await finishedTask(repo, pinnedTask());
    changeChecks(id, { run: `test -f ${PINNED}` });
    const record = repo.read(recordPath(id));
    const argv = ["approve", id, "--contract", "--reason", REASON, "--json"];

    const untyped = failure(await ariWithoutTerminal(repo, argv));
    const refused = await ari(repo, argv, { stdin: "n" });

    expect(untyped._tag).toBe("ApproveNeedsTerminal");
    expect(refused.exitCode).toBe(0);
    expect((JSON.parse(refused.stdout) as Failure).error._tag).toBe("Cancel");
    expect(refused.stderr).toContain("Accept a changed contract\n");
    expect(refused.stderr).toContain(`  ${id}\n\n  Reason  ${REASON}\n`);
    expect(repo.read(recordPath(id))).toBe(record);
  });
});

describe("ari verify of a done contract after its finish", () => {
  test("still fails a contract changed without an accepted change, in local and --base modes", async () => {
    const before = await repo.git("rev-parse", "HEAD");
    const { id } = await finishedTask(repo, pinnedTask());
    changeChecks(id, { run: `test -f ${PINNED}` });

    const local = await verifyIn(repo, []);
    await repo.commitAll("change the done contract without a person");
    const ranged = await verifyIn(repo, ["--base", before]);

    for (const { exitCode, report } of [local, ranged]) {
      expect(exitCode).toBe(1);
      expect(entryOf(report, id).problems).toContain(CONTRACT_CHANGED);
    }
  });

  test("fails a change after the finish that names other frozen values or comes with another record change", async () => {
    const before = await repo.git("rev-parse", "HEAD");
    const { id } = await finishedTask(repo, pinnedTask());
    const other = await finishedTask(repo, pinnedTask({ title: "Finish more source" }), { "src/more.txt": "more\n" });
    const forged = changeChecks(id, { run: `test -f ${PINNED}` });
    rewriteRecord(repo.root, id, (record) => {
      const locks = frozenDigest(record.lockHashes);
      const detail = `Swap the gates (contract ${hashContract(forged)}, gates ${"0".repeat(64)}, locks ${locks}, tests ${locks})`;
      record.contractHash = hashContract(forged);
      record.history.push({ at: FORGED_AT, by: null, detail, stage: null, type: "amended" });
    });
    changeChecks(other.id, { run: `test -f ${PINNED}` }, { title: "Finish more source" });
    await expectOk(repo, ["approve", other.id, "--contract", "--reason", REASON]);
    rewriteRecord(repo.root, other.id, (record) => {
      record.stageTestHashes = { "src/forged.test.ts": "0".repeat(64) };
    });
    await repo.commitAll("change two done tasks after their finish");

    const { exitCode, report } = await verifyIn(repo, ["--base", before]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toContain(
      `the change accepted at ${FORGED_AT}, after the task finished, names another gates hash; ${DONE_LIMIT}`,
    );
    expect(entryOf(report, other.id).problems).toEqual([changedAfterFinish(other.finish, ["stageTestHashes"])]);
  });

  test.each<[string, (record: TaskRecord, head: string) => string]>([
    ["moves the base", (record, head) => `, base ${record.base} -> ${head}`],
    ["names other lock hashes", () => ""],
  ])("fails a forged change after the finish that %s", async (part, suffix) => {
    const before = await repo.git("rev-parse", "HEAD");
    const { id } = await finishedTask(repo, pinnedTask());
    const head = await repo.git("rev-parse", "HEAD");
    const forged = changeChecks(id, { run: `test -f ${PINNED}` });
    rewriteRecord(repo.root, id, (record) => {
      const tests = frozenDigest(record.stageTestHashes);
      const locks = suffix(record, head) === "" ? "0".repeat(64) : frozenDigest(record.lockHashes);
      const digests = `gates ${record.gatesHash}, locks ${locks}, tests ${tests}${suffix(record, head)}`;
      const detail = `Forge it (contract ${hashContract(forged)}, ${digests})`;
      record.contractHash = hashContract(forged);
      record.history.push({ at: FORGED_AT, by: null, detail, stage: null, type: "amended" });
    });
    await repo.commitAll("forge a change after the finish");

    const { exitCode, report } = await verifyIn(repo, ["--base", before]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toContain(
      `the change accepted at ${FORGED_AT}, after the task finished, ${part}; ${DONE_LIMIT}`,
    );
  });

  test.each<[string, (record: TaskRecord) => void, string]>([
    [
      "another gates hash",
      (record) => {
        record.gatesHash = "1".repeat(64);
      },
      "changed gatesHash",
    ],
    [
      "no contract hash",
      (record) => {
        record.contractHash = null;
      },
      "holds a contractHash that its start and accepted changes did not freeze",
    ],
  ])("still fails a finish that froze %s when a later change follows it", async (_label, tamper, problem) => {
    const before = await repo.git("rev-parse", "HEAD");
    const id = await startedTask(repo, pinnedTask());
    await repo.commitAll("start the task");
    repo.write(DONE_FILE, "done\n");
    await expectOk(repo, ["done"]);
    rewriteRecord(repo.root, id, tamper);
    await repo.commitAll("finish the task with tampered frozen values");
    const forged = changeChecks(id, { run: `test -f ${PINNED}` });
    rewriteRecord(repo.root, id, (record) => {
      const digests = `gates ${record.gatesHash}, locks ${frozenDigest(record.lockHashes)}, tests ${frozenDigest(record.stageTestHashes)}`;
      record.contractHash = hashContract(forged);
      record.history.push({
        at: FORGED_AT,
        by: null,
        detail: `Hide it (contract ${hashContract(forged)}, ${digests})`,
        stage: null,
        type: "amended",
      });
    });
    await repo.commitAll("change the done task after its finish");

    const { exitCode, report } = await verifyIn(repo, ["--base", before]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toContainEqual(expect.stringContaining(problem));
  });

  test("judges a change accepted in the finishing commit by the limits of a done task", async () => {
    const before = await repo.git("rev-parse", "HEAD");
    const accepted = await finishedAround(repo, pinnedTask(), async (finishing) => {
      changeChecks(finishing, { run: `test -f ${PINNED}` });
      await expectOk(repo, ["approve", finishing, "--contract", "--reason", REASON]);
    });
    const forged = await finishedAround(
      repo,
      pinnedTask({ title: "Finish more source" }),
      async (finishing) => {
        const text = changeChecks(finishing, { run: `test -f ${PINNED}` }, { title: "Finish more source" });
        rewriteRecord(repo.root, finishing, (record) => {
          const locks = frozenDigest(record.lockHashes);
          const detail = `Swap the gates (contract ${hashContract(text)}, gates ${"0".repeat(64)}, locks ${locks}, tests ${frozenDigest(record.stageTestHashes)})`;
          record.contractHash = hashContract(text);
          record.history.push({ at: FORGED_AT, by: null, detail, stage: null, type: "amended" });
        });
      },
      { "src/more.txt": "more\n" },
    );

    const { report } = await verifyIn(repo, ["--base", before]);

    expect(findingsOf(entryOf(report, accepted.id))).toEqual([]);
    expect(entryOf(report, forged.id).problems).toContain(
      `the change accepted at ${FORGED_AT}, after the task finished, names another gates hash; ${DONE_LIMIT}`,
    );
  });

  test("selects the accepted checks with the pack the task finished under, not a pack edited later", async () => {
    const pack = (expectation: string): string =>
      [
        "name: settle",
        "stages:",
        "  - name: build",
        "    instruction: Build it.",
        "    gates:",
        `      - { kind: checks, select: all, expect: ${expectation} }`,
        "      - { kind: scope }",
        "",
      ].join("\n");
    repo.write(SETTLE_PACK, pack("pass"));
    await repo.commitAll("a project pack");
    const before = await repo.git("rev-parse", "HEAD");
    const id = await startedTask(repo, pinnedTask({ pack: "settle" }));
    repo.write(DONE_FILE, "done\n");
    await expectOk(repo, ["done"]);
    await repo.commitAll("finish the task");
    changeChecks(id, { run: MISSING }, { pack: "settle" });
    await expectOk(repo, ["approve", id, "--contract", "--reason", REASON]);
    repo.write(SETTLE_PACK, pack("fail"));
    await repo.commitAll("accept a failing check and expect failures from the pack");

    const { report } = await verifyIn(repo, ["--base", before]);

    expect(checksGate(entryOf(report, id))).toMatchObject({
      details: ["pinned should pass but exited with 1"],
      ok: false,
    });
  });

  test(
    "with decisions.signing required, fails an unsigned accepted change and passes a signed one",
    async () => {
      await signingRepo(repo);
      await repo.commitAll("require signed decisions");
      await repo.git("checkout", "--quiet", "-b", "feature");
      const unsigned = await finishedTask(repo, pinnedTask());
      const signed = await finishedTask(repo, pinnedTask({ title: "Finish more source" }), {
        "src/more.txt": "more\n",
      });
      changeChecks(unsigned.id, { run: `test -f ${PINNED}` });
      changeChecks(signed.id, { run: `test -f ${PINNED}` }, { title: "Finish more source" });
      await expectDecided(repo, ["approve", unsigned.id, "--contract", "--reason", REASON]);
      await expectDecided(repo, ["approve", signed.id, "--contract", "--reason", REASON]);
      rewriteRecord(repo.root, unsigned.id, (record) => {
        delete record.signatures;
      });
      await repo.commitAll("accept the changed checks");
      const amended = recordOf(repo, unsigned.id).history.at(-1);

      const { exitCode, report } = await verifyIn(repo, ["--base", BASE_BRANCH]);

      expect(exitCode).toBe(1);
      expect(report.failed).toEqual([unsigned.id]);
      expect(entryOf(report, unsigned.id).problems).toEqual([
        `the contract decision of "${unsigned.id}" at ${amended?.at} carries no signature, but decisions.signing is required at ${BASE_BRANCH}`,
      ]);
      expect(findingsOf(entryOf(report, signed.id))).toEqual([]);
    },
    FLOW_TIMEOUT_MS,
  );
});
