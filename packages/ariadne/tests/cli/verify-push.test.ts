import { describe, expect, test } from "bun:test";
import type { GateKind } from "../../src/domain/types";
import { addNote } from "../../src/services/workflow";
import { startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import {
  CHECK,
  DONE_FILE,
  entryOf,
  forgeFinishedTask,
  reopenedProblem,
  rewriteRecord,
  SEED,
  withOrigin,
} from "../helpers/verify";
import { attested, NOT_TRUSTED } from "../helpers/verify-forge";
import { PROGRESS_PREFIX } from "../helpers/verify-output";
import {
  BROKEN_APP,
  basicProbed,
  commandProbe,
  finishProbed,
  fixProbed,
  GATE_FILE,
  GATED_PACK,
  GATED_PACK_PATH,
  gatedProbed,
  INVARIANT_FILE,
  NOT_RERUN,
  probed,
  probedDone,
  removeFiles,
  UNTRUSTED,
  verifyProbed,
  verifyTextProbed,
} from "../helpers/verify-push";

const SHIPPED_FILE = "src/shipped.txt";
const BUILT_FILE = "src/built.txt";
const NO_EVIDENCE = "the task is done but has no stage evidence";
const NEW_INCARNATION = "2026-11-30T00:00:00.000Z";
const EXPECTED_FAILURE = attested(
  "checks",
  "reproduce",
  'probe was expected to fail in stage "reproduce"; HEAD is past that stage',
);
const CHECKED_PACK = [
  "name: checked",
  "description: Only the contract's checks",
  "stages:",
  "  - name: only",
  "    instruction: Pass the checks.",
  "    gates:",
  "      - { kind: checks, select: all, expect: pass }",
  "",
].join("\n");

const repo = perTestRepo(() => seededRepo(SEED));

function skipped(gate: GateKind, stage: string): ReturnType<typeof attested> {
  return attested(gate, stage, NOT_RERUN);
}

function attestedLine(gate: GateKind, stage: string, reason = NOT_RERUN): string {
  return `  attested: ${gate} (${stage}): ${reason}`;
}

async function headCommit(): Promise<string> {
  return repo.git("rev-parse", "HEAD");
}

describe("plain ari verify starts no command", () => {
  test("re-runs no check or invariant of a done task, which --base re-runs and fails once they fail at HEAD", async () => {
    const probe = commandProbe(repo);
    await withOrigin(repo);
    const fork = await headCommit();
    const { id } = await finishProbed(repo, probe, basicProbed(), {
      [DONE_FILE]: "done\n",
      [INVARIANT_FILE]: "kept\n",
    });
    removeFiles(repo, [DONE_FILE, INVARIANT_FILE]);
    await repo.commitAll("remove the checked files");

    const local = await verifyProbed(repo, probe, []);
    const text = await verifyTextProbed(repo, probe, []);
    const ranged = await verifyProbed(repo, probe, ["--base", fork]);

    expect(local).toMatchObject({ commands: [], exitCode: 0, gitCalls: [] });
    expect(local.report).toMatchObject({ failed: [], mode: "local", ref: null });
    const entry = entryOf(local.report, id);
    expect(entry).toMatchObject({ ok: true, problems: [], stage: "implement" });
    expect(entry.gates.map((gate) => gate.gate)).toEqual(["scope", "locked"]);
    expect(entry.attested).toEqual([skipped("checks", "implement"), skipped("invariants", "implement")]);

    expect(text).toMatchObject({ commands: [], exitCode: 0, gitCalls: [] });
    expect(text.stderr.split("\n").filter((line) => line.startsWith(PROGRESS_PREFIX))).toEqual([]);
    expect(text.lines).toContain(`ok ${id} (implement)`);
    expect(text.lines.filter((line) => line.startsWith("  attested: "))).toEqual([
      attestedLine("checks", "implement"),
      attestedLine("invariants", "implement"),
    ]);

    expect(ranged.exitCode).toBe(1);
    expect(ranged.report.failed).toEqual([id]);
    expect(ranged.commands).toEqual(["works", "more", "last", "invariant"]);
    expect(ranged.gitCalls.filter((call) => call.includes("write-tree")).length).toBeGreaterThan(0);
    const gates = entryOf(ranged.report, id).gates;
    expect(gates.find((gate) => gate.gate === "checks")).toEqual({
      current: false,
      details: ["works should pass but exited with 1"],
      failing: [
        {
          command: probed("works", CHECK),
          exitCode: 1,
          expect: "pass",
          name: "works",
          ok: false,
          outputTail: "",
          timedOut: false,
        },
      ],
      gate: "checks",
      ok: false,
      recorded: true,
    });
    expect(gates.find((gate) => gate.gate === "invariants")).toMatchObject({ current: false, ok: false });
    expect(entryOf(ranged.report, id).attested).toEqual([]);
  });

  test("runs no command gate or check of a done and an active task, trusted or not", async () => {
    const probe = commandProbe(repo);
    await withOrigin(repo);
    const fork = await headCommit();
    repo.write(GATED_PACK_PATH, GATED_PACK);
    await repo.commitAll("add the gated pack");
    const shipped = await startedTask(repo, gatedProbed("Ship the gated work", "shipped", SHIPPED_FILE));
    repo.write(GATE_FILE, "gate\n");
    repo.write(SHIPPED_FILE, "shipped\n");
    await probedDone(repo, probe);
    await probedDone(repo, probe);
    await repo.commitAll(`finish ${shipped}`);
    const built = await startedTask(repo, gatedProbed("Build more gated work", "built", BUILT_FILE));
    repo.write(BUILT_FILE, "built\n");
    await probedDone(repo, probe);
    await repo.commitAll(`build ${built}`);
    removeFiles(repo, [GATE_FILE, SHIPPED_FILE, BUILT_FILE]);
    await repo.commitAll("remove the checked files");

    const trusted = await verifyProbed(repo, probe, []);
    const untrusted = await verifyProbed(repo, probe, [], { env: UNTRUSTED });
    const ranged = await verifyProbed(repo, probe, ["--base", fork]);

    for (const local of [trusted, untrusted]) {
      expect(local).toMatchObject({ commands: [], exitCode: 0, gitCalls: [], report: { failed: [] } });
      for (const id of [shipped, built]) {
        expect(entryOf(local.report, id)).toMatchObject({ ok: true, problems: [] });
        expect(entryOf(local.report, id).gates.map((gate) => gate.gate)).toEqual(["scope"]);
      }
    }
    expect(entryOf(trusted.report, shipped).attested).toEqual([skipped("checks", "ship"), skipped("command", "build")]);
    expect(entryOf(trusted.report, built).attested).toEqual([skipped("checks", "build"), skipped("command", "build")]);
    const notTrusted = attested("command", "build", NOT_TRUSTED);
    expect(entryOf(untrusted.report, shipped).attested).toEqual([notTrusted, notTrusted, skipped("checks", "ship")]);
    expect(entryOf(untrusted.report, built).attested).toEqual([notTrusted, notTrusted, skipped("checks", "build")]);

    expect(ranged.exitCode).toBe(1);
    expect(ranged.report.failed.toSorted()).toEqual([shipped, built].toSorted());
    expect(ranged.commands).toEqual(["shipped", "gate", "second-gate", "built"]);
    expect(ranged.gitCalls.filter((call) => call.includes("write-tree")).length).toBeGreaterThan(0);
    const commandGates = entryOf(ranged.report, shipped).gates.filter((gate) => gate.gate === "command");
    expect(commandGates).toMatchObject([
      { current: false, ok: false, recorded: true },
      { current: true, ok: true, recorded: true },
    ]);
    expect(commandGates[0]?.details).toContain("command should pass but exited with 1");
    expect(entryOf(ranged.report, built).gates.find((gate) => gate.gate === "checks")).toMatchObject({
      current: false,
      details: ["built should pass but exited with 1"],
      ok: false,
    });
  });

  test("makes no base worktree and runs no regression.setup, which --base runs and fails once the bug is back", async () => {
    const probe = commandProbe(repo);
    await withOrigin(repo);
    const fork = await headCommit();
    editConfig(repo, (config) => {
      config.regression = { setup: [probed("setup")] };
    });
    await repo.commitAll("prepare the base worktree");
    const { id } = await fixProbed(repo, probe);
    repo.write("src/app.txt", BROKEN_APP);
    await repo.commitAll("bring the bug back");

    const trusted = await verifyProbed(repo, probe, []);
    const untrusted = await verifyProbed(repo, probe, [], { env: UNTRUSTED });
    const ranged = await verifyProbed(repo, probe, ["--base", fork]);

    for (const local of [trusted, untrusted]) {
      expect(local).toMatchObject({ commands: [], exitCode: 0, gitCalls: [], report: { failed: [] } });
      expect(entryOf(local.report, id)).toMatchObject({ ok: true, problems: [] });
      expect(entryOf(local.report, id).gates.map((gate) => gate.gate)).toEqual(["scope", "locked"]);
    }
    expect(entryOf(trusted.report, id).attested).toEqual([
      EXPECTED_FAILURE,
      skipped("checks", "fix"),
      skipped("regression", "fix"),
    ]);
    expect(entryOf(untrusted.report, id).attested).toEqual([
      EXPECTED_FAILURE,
      attested("regression", "fix", NOT_TRUSTED),
      skipped("checks", "fix"),
    ]);

    expect(ranged.exitCode).toBe(1);
    expect(ranged.report.failed).toEqual([id]);
    expect(ranged.commands).toEqual(["regression", "setup", "regression", "regression"]);
    expect(ranged.gitCalls.filter((call) => call.includes("worktree add"))).toHaveLength(1);
    expect(ranged.gitCalls.filter((call) => call.includes("write-tree")).length).toBeGreaterThan(0);
    const regression = entryOf(ranged.report, id).gates.find((gate) => gate.gate === "regression");
    expect(regression).toMatchObject({ current: false, ok: false, recorded: true });
    expect(regression?.details).toContain("probe should pass but exited with 1");
  });

  test("prints nothing to reproduce only for a task that skipped no gate", async () => {
    const probe = commandProbe(repo);
    await withOrigin(repo);
    repo.write(".ari/packs/checked.yaml", CHECKED_PACK);
    await repo.commitAll("add the checked pack");
    const { id } = await finishProbed(repo, probe, basicProbed({ invariants: [], pack: "checked" }), {
      [DONE_FILE]: "done\n",
    });

    const text = await verifyTextProbed(repo, probe, []);

    expect(text).toMatchObject({ commands: [], exitCode: 0, gitCalls: [] });
    expect(text.lines).toContain(`ok ${id} (only)`);
    expect(text.lines).toContain(attestedLine("checks", "only"));
    expect(text.lines.filter((line) => line.includes("nothing to reproduce"))).toEqual([]);
  });
});

describe("plain ari verify lists no skipped gate for a task whose commands no mode runs", () => {
  test("a done task that only gained a note and a done task without evidence", async () => {
    const probe = commandProbe(repo);
    const { id } = await finishProbed(repo, probe, basicProbed(), {
      [DONE_FILE]: "done\n",
      [INVARIANT_FILE]: "kept\n",
    });
    await addNote(repo.root, "The parser rejects tabs", { task: id });

    const noted = await verifyProbed(repo, probe, []);
    await repo.commitAll("note on the finished task");
    rewriteRecord(repo.root, id, (record) => {
      record.evidence = [];
    });
    const bare = await verifyProbed(repo, probe, []);

    expect(noted).toMatchObject({ commands: [], exitCode: 0, gitCalls: [] });
    expect(entryOf(noted.report, id)).toMatchObject({ attested: [], gates: [], ok: true, problems: [] });
    expect(bare).toMatchObject({ commands: [], exitCode: 1, gitCalls: [] });
    expect(entryOf(bare.report, id)).toMatchObject({ attested: [], gates: [], ok: false });
    expect(entryOf(bare.report, id).problems).toContain(NO_EVIDENCE);
  });

  test("a done task that an unpushed commit replaced with a new task of its id, beside another unpushed done task", async () => {
    const probe = commandProbe(repo);
    await withOrigin(repo);
    const { finish, id } = await finishProbed(repo, probe, basicProbed(), {
      [DONE_FILE]: "done\n",
      [INVARIANT_FILE]: "kept\n",
    });
    const other = await finishProbed(repo, probe, basicProbed({ title: "Finish more source" }), {
      "src/second.txt": "second\n",
    });
    forgeFinishedTask(repo.root, id, basicProbed(), probed("forged"));
    rewriteRecord(repo.root, id, (record) => {
      const [created] = record.history;
      if (created !== undefined) created.at = NEW_INCARNATION;
    });
    await repo.commitAll(`claim a new task under ${id}`);

    const replaced = await verifyProbed(repo, probe, []);

    expect(replaced).toMatchObject({ commands: [], exitCode: 1, gitCalls: [] });
    expect(replaced.report.failed).toEqual([id]);
    expect(entryOf(replaced.report, id).problems).toContain(reopenedProblem(id, finish, "replaced"));
    expect(entryOf(replaced.report, id).attested.filter(({ reason }) => reason === NOT_RERUN)).toEqual([]);
    expect(entryOf(replaced.report, other.id).attested).toEqual([
      skipped("checks", "implement"),
      skipped("invariants", "implement"),
    ]);
  });
});
