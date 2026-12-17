import { describe, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { hashContract } from "../../src/domain/contract";
import { ari, ariJson, expectOk, startedTask } from "../helpers/cli";
import { designText } from "../helpers/design";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { type ContractFields, contractText } from "../helpers/tasks";
import {
  CHECK,
  contractPath,
  counterLines,
  DONE_FILE,
  docsTask,
  entryOf,
  finishedTask,
  LOCKED_FILE,
  rewriteRecord,
  SEED,
  short,
  sourceTask,
  type Verified,
  verifyIn,
} from "../helpers/verify";
import {
  approvedStages,
  attested,
  checksGate,
  forgeDone,
  forgedTask,
  implementGates,
  LONG_DESIGN,
  NOT_TRUSTED,
  passedCheck,
  passedGate,
  recordOf,
  sdlcEvidence,
  stageEvidence,
} from "../helpers/verify-forge";

const GATE_SCRIPT = "tools/gate.sh";
const GATE_COMMAND = `sh ${GATE_SCRIPT}`;
const REVIEW_GATE_COMMAND = "ariadne review --strict";
const LAUNCHED_REVIEW_COMMAND = "env ARI_REVIEW_PROBE=1 bun ./node_modules/.bin/ari review";
const GATED_PACK = [
  "name: gated",
  "description: Implement, then run the project's gate commands",
  "stages:",
  "  - name: implement",
  "    instruction: Implement and pass the gate commands.",
  "    gates:",
  "      - { kind: checks, select: all, expect: pass }",
  `      - { kind: command, run: "${GATE_COMMAND}" }`,
  `      - { kind: command, run: "${REVIEW_GATE_COMMAND}" }`,
  `      - { kind: command, run: "${LAUNCHED_REVIEW_COMMAND}" }`,
  "      - { kind: scope }",
  "",
].join("\n");
const PACKAGE_ROOT = join(import.meta.dir, "..", "..");
const TRACED_DESIGN = designText("Finish the source", { "Acceptance criteria": "- AC-1: The change is done" });
const UNTRACED_DESIGN = designText("Finish the source", { "Acceptance criteria": "- nothing is traced here" });
const SECOND = 1000;

const repo = perTestRepo(() => seededRepo(SEED));

function designOf(id: string): string {
  return `.ari/designs/${id}.md`;
}

function twoCriteria(): ContractFields {
  return sourceTask({
    checks: { more: { run: "test -f src/more.txt" }, works: { run: CHECK } },
    criteria: [
      { checks: ["works"], id: "AC-1", text: "The change is done" },
      { checks: ["more"], id: "AC-2", text: "The extra file exists" },
    ],
    pack: "feature",
  });
}

function missingCriterion(id: string): string {
  return `Add '- AC-1: <what must be true>' under 'Acceptance criteria' in ${designOf(id)}; the contract has AC-1`;
}

async function approvedDesign(id: string, text: string): Promise<void> {
  repo.write(designOf(id), text);
  await expectOk(repo, ["approve", id]);
  await expectOk(repo, ["done"]);
}

async function finishFeature(id: string): Promise<void> {
  repo.write(DONE_FILE, "done\n");
  await expectOk(repo, ["done"]);
  await expectOk(repo, ["approve", id]);
  await expectOk(repo, ["done"]);
}

async function headCommit(): Promise<string> {
  return repo.git("rev-parse", "HEAD");
}

function forgedSdlc(fields: Partial<ContractFields> = {}, files: Record<string, string> = {}): Promise<string> {
  return forgedTask(repo, sourceTask({ pack: "sdlc", ...fields }), { [DONE_FILE]: "done\n", ...files }, (id) =>
    forgeDone(repo.root, id, sdlcEvidence(CHECK), approvedStages("design", "review")),
  );
}

function artifactOf(verified: Verified, id: string): unknown[] {
  return entryOf(verified.report, id).gates.filter((gate) => gate.gate === "artifact");
}

async function untrustedVerify(argv: readonly string[]): Promise<Verified & { text: string }> {
  const env = { ARI_TRUST_CONFIG: "0" };
  const json = await ari(repo, ["verify", ...argv, "--json"], { env });
  const text = await ari(repo, ["verify", ...argv], { env });
  return { exitCode: json.exitCode, report: JSON.parse(json.stdout), text: text.stdout };
}

describe("ari verify recomputes the design of a done task", () => {
  test("fails a design that is too short at the finishing commit", async () => {
    const base = await headCommit();
    const id = await forgedSdlc();
    repo.write(designOf(id), "# Short\n");
    await repo.commitAll("forge the record");

    const verified = await verifyIn(repo, ["--base", base]);

    expect(verified.exitCode).toBe(1);
    expect(artifactOf(verified, id)).toMatchObject([
      { current: false, details: [`${designOf(id)} has 8 bytes; it needs at least 200`], ok: false },
    ]);
  });

  test("fails a feature design that lacks a required section", async () => {
    const base = await headCommit();
    const id = await forgedTask(repo, sourceTask({ pack: "feature" }), { [DONE_FILE]: "done\n" }, (task) =>
      forgeDone(
        repo.root,
        task,
        [
          stageEvidence("design", [passedGate("artifact"), passedGate("approval"), passedGate("scope")]),
          stageEvidence("implement", [passedGate("criteria"), ...implementGates(CHECK)]),
          stageEvidence("review", [passedGate("review"), ...implementGates(CHECK)]),
        ],
        approvedStages("design", "review"),
      ),
    );
    const full = designText("Finish the source", { "Acceptance criteria": "- AC-1: The change is done" });
    repo.write(designOf(id), full.slice(0, full.indexOf("## Risks and open questions")));
    await repo.commitAll("forge the record");

    const verified = await verifyIn(repo, ["--base", base]);
    const [artifact] = artifactOf(verified, id) as { details: string[]; ok: boolean }[];

    expect(verified.exitCode).toBe(1);
    expect(artifact?.ok).toBe(false);
    expect(artifact?.details).toContain(`Add the section 'Risks and open questions' to ${designOf(id)}`);
  });

  test("lists a design as attested when git ignores it through a rule older than the range", async () => {
    repo.write(".gitignore", ".ari/designs/\n");
    await repo.commitAll("ignore the designs");
    const base = await headCommit();
    const id = await forgedSdlc();
    repo.write(designOf(id), LONG_DESIGN);
    const head = await repo.commitAll("forge the record");

    const verified = await verifyIn(repo, ["--base", base]);
    const entry = entryOf(verified.report, id);

    expect(verified.exitCode).toBe(0);
    expect(artifactOf(verified, id)).toEqual([]);
    expect(entry.attested).toContainEqual(
      attested("artifact", "design", `${designOf(id)} is ignored by git at ${short(head)}`),
    );
  });

  test("fails a missing design that a rule added in the range ignores", async () => {
    const base = await headCommit();
    const id = await forgedSdlc({ scope: ["src/**", ".gitignore"] }, { ".gitignore": ".ari/designs/\n" });
    await repo.commitAll("forge the record");

    const verified = await verifyIn(repo, ["--base", base]);

    expect(verified.exitCode).toBe(1);
    expect(artifactOf(verified, id)).toMatchObject([
      {
        current: false,
        details: [`${designOf(id)} is ignored only through .gitignore, which changed in this range`],
        ok: false,
      },
    ]);
  });

  test("keeps a design that was whole at the finishing commit and deleted later", async () => {
    const base = await headCommit();
    const id = await forgedSdlc();
    repo.write(designOf(id), LONG_DESIGN);
    await repo.commitAll(`finish ${id} with its design`);
    rmSync(join(repo.root, designOf(id)));
    await repo.commitAll(`drop the design of ${id}`);

    const verified = await verifyIn(repo, ["--base", base]);

    expect(verified.exitCode).toBe(0);
    expect(artifactOf(verified, id)).toMatchObject([{ current: true, details: [], ok: true }]);
  });

  test("fails a design that only a commit after the finishing commit adds", async () => {
    const base = await headCommit();
    const id = await forgedSdlc();
    await repo.git("add", "--", ".ari/tasks", "src");
    await repo.git("commit", "--quiet", "--message", `finish ${id} without its design`);
    repo.write(designOf(id), LONG_DESIGN);
    await repo.commitAll(`add the design of ${id}`);

    const verified = await verifyIn(repo, ["--base", base]);

    expect(verified.exitCode).toBe(1);
    expect(artifactOf(verified, id)).toMatchObject([
      { current: false, details: [`${designOf(id)} does not exist`], ok: false },
    ]);
  });

  test("keeps a design that a person traced before an accepted change added a criterion", async () => {
    const base = await headCommit();
    const id = await startedTask(repo, sourceTask({ pack: "feature" }));
    const contracted = await headCommit();
    await approvedDesign(id, TRACED_DESIGN);
    repo.write(contractPath(id), contractText(twoCriteria()));
    await expectOk(repo, ["approve", id, "--contract", "--reason", "The change needs a second file"]);
    repo.write("src/more.txt", "more\n");
    await finishFeature(id);
    await repo.commitAll(`finish ${id}`);
    const accepted = recordOf(repo, id).history.find((event) => event.type === "amended")?.at ?? "";

    const verified = await verifyIn(repo, ["--base", base]);

    expect(verified.exitCode).toBe(0);
    expect(artifactOf(verified, id)).toMatchObject([{ current: true, details: [], ok: true }]);
    expect(entryOf(verified.report, id).attested).toContainEqual(
      attested(
        "artifact",
        "design",
        `the contract changed after stage "design" passed (accepted at ${accepted}); ${designOf(id)} is traced against the criteria of ${contractPath(id)} at ${short(contracted)}`,
      ),
    );
  });

  test("traces a design against the contract that the committed start froze", async () => {
    const base = await headCommit();
    const id = await startedTask(repo, sourceTask({ pack: "feature" }));
    const contracted = await headCommit();
    await repo.commitAll(`start ${id}`);
    await approvedDesign(id, TRACED_DESIGN);
    repo.write(contractPath(id), contractText(twoCriteria()));
    await expectOk(repo, ["approve", id, "--contract", "--reason", "The change needs a second file"]);
    repo.write("src/more.txt", "more\n");
    await finishFeature(id);
    await repo.commitAll(`finish ${id}`);

    const verified = await verifyIn(repo, ["--base", base]);

    expect(verified.exitCode).toBe(0);
    expect(artifactOf(verified, id)).toMatchObject([{ current: true, details: [], ok: true }]);
    expect(entryOf(verified.report, id).attested.filter((entry) => entry.gate === "artifact")).toMatchObject([
      {
        reason: expect.stringContaining(
          `is traced against the criteria of ${contractPath(id)} at ${short(contracted)}`,
        ),
      },
    ]);
  });

  test("fails a design traced against a contract that git never held", async () => {
    const base = await headCommit();
    const fields = sourceTask({ pack: "feature" });
    const { id } = await ariJson<{ id: string }>(repo, ["task", "--new", fields.title]);
    repo.write(contractPath(id), contractText(fields));
    await expectOk(repo, ["task", id, "--ready"]);
    await expectOk(repo, ["task", id, "--start"]);
    await approvedDesign(id, TRACED_DESIGN);
    repo.write(contractPath(id), contractText(twoCriteria()));
    await expectOk(repo, ["approve", id, "--contract", "--reason", "The change needs a second file"]);
    repo.write("src/more.txt", "more\n");
    await finishFeature(id);
    await repo.commitAll(`finish ${id}`);
    const accepted = recordOf(repo, id).history.find((event) => event.type === "amended")?.at ?? "";

    const verified = await verifyIn(repo, ["--base", base]);
    const [artifact] = artifactOf(verified, id) as { details: string[]; ok: boolean }[];

    expect(verified.exitCode).toBe(1);
    expect(artifact?.ok).toBe(false);
    expect(artifact?.details).toContain(
      `the record accepts a contract change at ${accepted}, after stage "design" passed, but git holds no earlier contract of the task to trace ${designOf(id)} against`,
    );
  });

  test("fails a design that drops its criteria after an accepted change that kept them", async () => {
    const base = await headCommit();
    const id = await startedTask(repo, sourceTask({ pack: "feature" }));
    await approvedDesign(id, TRACED_DESIGN);
    repo.write(contractPath(id), contractText(sourceTask({ pack: "feature", scope: ["src/**", "docs/**"] })));
    await expectOk(repo, ["approve", id, "--contract", "--reason", "The change may touch the docs"]);
    repo.write(designOf(id), UNTRACED_DESIGN);
    await finishFeature(id);
    await repo.commitAll(`finish ${id}`);

    const verified = await verifyIn(repo, ["--base", base]);
    const [artifact] = artifactOf(verified, id) as { details: string[]; ok: boolean }[];

    expect(verified.exitCode).toBe(1);
    expect(artifact?.ok).toBe(false);
    expect(artifact?.details).toContain(missingCriterion(id));
    expect(entryOf(verified.report, id).attested.map((entry) => entry.gate)).not.toContain("artifact");
  });

  test("fails a design whose criteria only a bare amended event would excuse", async () => {
    const base = await headCommit();
    const id = await startedTask(repo, sourceTask({ pack: "feature" }));
    await approvedDesign(id, TRACED_DESIGN);
    repo.write(designOf(id), UNTRACED_DESIGN);
    await finishFeature(id);
    rewriteRecord(repo.root, id, (record) => {
      const at = new Date(Date.now() + SECOND).toISOString();
      record.history = [...record.history, { at, by: null, detail: null, stage: null, type: "amended" }];
    });
    await repo.commitAll(`finish ${id}`);

    const verified = await verifyIn(repo, ["--base", base]);
    const [artifact] = artifactOf(verified, id) as { details: string[]; ok: boolean }[];

    expect(verified.exitCode).toBe(1);
    expect(artifact?.ok).toBe(false);
    expect(artifact?.details).toContain(missingCriterion(id));
    expect(entryOf(verified.report, id).attested.map((entry) => entry.gate)).not.toContain("artifact");
  });
});

describe("ari verify recomputes the criteria and command gates of a done task", () => {
  test("names each criteria problem of the contract that the record claims passed", async () => {
    const base = await headCommit();
    const id = await startedTask(repo, sourceTask());
    const forged = contractText(
      sourceTask({ criteria: [{ checks: ["works", "missing"], id: "AC-1", text: "The change is done" }] }),
    );
    repo.write(contractPath(id), forged);
    rewriteRecord(repo.root, id, (record) => {
      record.contractHash = hashContract(forged);
    });
    repo.write(DONE_FILE, "done\n");
    forgeDone(repo.root, id, [stageEvidence("implement", [passedGate("criteria"), ...implementGates(CHECK)])]);
    await repo.commitAll("forge the record");

    const { exitCode, report } = await verifyIn(repo, ["--base", base]);
    const entry = entryOf(report, id);

    expect(exitCode).toBe(1);
    expect(entry.problems).toContain(
      'the record passed the criteria gate, but the contract fails it: criterion AC-1 names unknown check "missing"',
    );
    expect(entry.gates.map((gate) => gate.gate)).not.toContain("criteria");
  });

  test("re-runs a command gate when the configuration is trusted and attests it otherwise", async () => {
    const counter = join(repo.parent, "gate-count");
    repo.write(".ari/packs/gated.yaml", GATED_PACK);
    repo.write(GATE_SCRIPT, `echo ran >> '${counter}'\ntest -f src/gate.txt\n`);
    await repo.commitAll("add the gated pack");
    const base = await headCommit();
    const id = await forgedTask(repo, sourceTask({ pack: "gated" }), { [DONE_FILE]: "done\n" }, (task) =>
      forgeDone(repo.root, task, [
        stageEvidence("implement", [
          checksGate(CHECK),
          passedGate("command", `${GATE_COMMAND} passed`, [passedCheck("command", GATE_COMMAND)]),
          passedGate("command", `${REVIEW_GATE_COMMAND} passed`, [passedCheck("command", REVIEW_GATE_COMMAND)]),
          passedGate("command", `${LAUNCHED_REVIEW_COMMAND} passed`, [passedCheck("command", LAUNCHED_REVIEW_COMMAND)]),
          passedGate("scope"),
        ]),
      ]),
    );
    await repo.commitAll("forge the record");
    const verdicts = [REVIEW_GATE_COMMAND, LAUNCHED_REVIEW_COMMAND].map((command) =>
      attested("command", "implement", `the verdict of the review command "${command}" is not recomputed`),
    );

    const trusted = await verifyIn(repo, ["--base", base]);
    const ran = counterLines(counter);
    const untrusted = await untrustedVerify(["--base", base]);

    expect(trusted.exitCode).toBe(1);
    expect(ran).toBe(1);
    const commands = entryOf(trusted.report, id).gates.filter((gate) => gate.gate === "command");
    expect(commands).toMatchObject([{ current: false, ok: false, recorded: true }]);
    expect(commands[0]?.details).toContain("command should pass but exited with 1");
    expect(entryOf(trusted.report, id).attested).toEqual(verdicts);

    expect(untrusted.exitCode).toBe(0);
    expect(counterLines(counter)).toBe(ran);
    expect(entryOf(untrusted.report, id).gates.map((gate) => gate.gate)).toEqual(["checks", "scope"]);
    expect(entryOf(untrusted.report, id).attested).toEqual([
      attested("command", "implement", NOT_TRUSTED),
      ...verdicts,
    ]);
    expect(untrusted.text).toContain(`  attested: command (implement): ${NOT_TRUSTED}`);
  });
});

describe("ari verify lists what it takes on trust", () => {
  test("lists nothing for a basic task", async () => {
    const { id } = await finishedTask(repo, sourceTask());

    const { exitCode, report } = await verifyIn(repo, ["--all"]);

    expect(exitCode).toBe(0);
    expect(entryOf(report, id).attested).toEqual([]);
  });

  test("lists the expected failures of earlier stages and the test hashes of a tdd task", async () => {
    const base = await headCommit();
    const later = [checksGate(CHECK), passedGate("tests-unchanged"), ...implementGates(CHECK).slice(1)];
    const id = await forgedTask(repo, sourceTask({ pack: "tdd" }), { [DONE_FILE]: "done\n" }, (task) =>
      forgeDone(repo.root, task, [
        stageEvidence("red", [passedGate("criteria"), checksGate(CHECK, "fail"), passedGate("scope")]),
        stageEvidence("green", later),
        stageEvidence("refactor", later),
      ]),
    );
    await repo.commitAll("forge the record");

    const { exitCode, report } = await verifyIn(repo, ["--base", base]);

    expect(exitCode).toBe(0);
    expect(entryOf(report, id).attested).toEqual([
      attested("checks", "red", 'works was expected to fail in stage "red"; HEAD is past that stage'),
      ...["green", "refactor"].map((stage) =>
        attested("tests-unchanged", stage, `the test files at the start of stage "${stage}" are not in git`),
      ),
    ]);
  });

  test("lists the scope of a squash commit that starts and finishes several tasks", async () => {
    await repo.git("checkout", "--quiet", "-b", "feature");
    const source = await finishedTask(repo, sourceTask({ lock: [LOCKED_FILE] }));
    const docs = await finishedTask(repo, docsTask(), { "docs/done.md": "done\n" });
    await repo.git("checkout", "--quiet", "main");
    await repo.git("merge", "--quiet", "--squash", "feature");
    await repo.git("commit", "--quiet", "--message", "squash the feature");
    const squash = await headCommit();
    const before = await repo.git("rev-parse", "main~1");
    const scope = attested(
      "scope",
      "implement",
      `${short(squash)} starts and finishes 2 tasks; its paths are checked against the union of their scopes`,
    );
    const locks = attested(
      "locked",
      "implement",
      `the base commit ${short(recordOf(repo, source.id).base ?? "")} is not an ancestor of ${short(squash)}; the locked files are compared with ${short(before)}, the parent of the start commit`,
    );

    const { exitCode, report } = await verifyIn(repo, ["--base", "main~1"]);

    expect(exitCode).toBe(0);
    expect(entryOf(report, source.id).attested).toEqual([scope, locks]);
    expect(entryOf(report, docs.id).attested).toEqual([scope]);
  });

  test("documents which gates verify recomputes and which it attests", () => {
    const reference = readFileSync(join(PACKAGE_ROOT, "docs", "reference.md"), "utf8");
    const design = readFileSync(join(PACKAGE_ROOT, "docs", "design.md"), "utf8");
    const security = readFileSync(join(PACKAGE_ROOT, "..", "..", "SECURITY.md"), "utf8");
    const agents = readFileSync(join(PACKAGE_ROOT, "AGENTS.md"), "utf8");
    const reasons = [
      "is not recomputed",
      "the approval is not signed",
      "are not in git",
      "was expected to fail in stage",
      "is ignored by git at",
      "is ignored only through",
      NOT_TRUSTED,
      "is not in this clone",
      "starts and finishes",
    ];

    for (const reason of reasons) expect(reference, reason).toContain(reason);
    for (const text of [reference, design]) {
      expect(text).toContain("attested");
      expect(text).toContain("credentials");
    }
    expect(security).toContain("attested");
    expect(agents).toContain("isTrusted");
    expect(agents).toContain("runConfigSpecs");
  });
});
