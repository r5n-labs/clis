import { describe, expect, test } from "bun:test";
import type { DoctorReport } from "../../src/services/doctor/result";
import { stateDirectory, withKnowledgeIdsLock } from "../../src/services/store";
import { projectMemory, turnAutoMemoryOff, writeProposal as writeImport, writeMemory } from "../helpers/claude-memory";
import { type AriResult, ariJson as ariJsonAsync, ari as ariProcess, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import type { ContractFields } from "../helpers/tasks";
import { addEntries, ari, ariJson, configure, entry, seedProposalFixture, statuses, writeProposal } from "./helpers";

type Failure = { error: { _tag: string; message: string; hint: string; exitCode: number } };
type Archived = { id: string; reason: string; supersededBy: string | null };
type Report = { archived: Archived[]; activeBytes: number; maxBytes: number; protectedBytes?: number };

const OVER_BUDGET = "KnowledgeOverBudget";
const ASK_A_PERSON = "ask a person to archive a constraint or decision or to raise knowledge.maxBytes";
const LOCK_WAIT = "Another ari process is still changing the knowledge entry ids";
const REPEATED = "Keep this rule in every package. ";
const REPEATS = 27;
const SLACK = 5;
const FIELDS: ContractFields = {
  checks: { feature: { run: "test -f src/feature.txt" } },
  criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
  pack: "sdlc",
  scope: ["src/**"],
  title: "Add the feature",
};

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function bytes(...texts: string[]): number {
  return texts.reduce((sum, text) => sum + Buffer.byteLength(text), 0);
}

function refused(run: AriResult): Failure["error"] {
  expect(run.exitCode, run.stderr).toBe(1);
  return (JSON.parse(run.stdout) as Failure).error;
}

function overBudget(total: number, maxBytes: number): string {
  return `Constraints and decisions would hold ${total} bytes of active text, over knowledge.maxBytes (${maxBytes})`;
}

function pass(...extra: string[]): Report {
  const run = ariJson<Report>(repo, "memory", "--sleep", ...extra);
  expect(run.exitCode, run.stderr).toBe(0);
  return run.data;
}

function globalNote(kind: string, text: string): AriResult {
  return ari(repo, "note", "--global", "--kind", kind, text, "--json");
}

describe("the knowledge budget when an entry is written", () => {
  test("refuses the constraint note that takes constraints and decisions past the budget, so no later pass archives a fact for it", async () => {
    configure(repo, { maxBytes: 2000, maxEntryBytes: 1000 });
    const texts = [0, 1, 2].map((index) => `Constraint ${index}: ${REPEATED.repeat(REPEATS).trim()}`);
    const [first = "", second = "", third = ""] = texts;
    expect(globalNote("constraint", first).exitCode).toBe(0);
    expect(globalNote("constraint", second).exitCode).toBe(0);
    const before = statuses(repo);

    const error = refused(globalNote("constraint", third));

    expect(error._tag).toBe(OVER_BUDGET);
    expect(error.message).toBe(overBudget(bytes(first, second, third), 2000));
    expect(error.hint).toContain("ari note");
    expect(error.hint).toContain(ASK_A_PERSON);
    expect(error.hint).not.toContain("--archive");
    expect(statuses(repo)).toEqual(before);

    addEntries(
      repo,
      entry({ id: "useful-fact", text: "The release workflow needs npm 11." }),
      entry({ id: "useful-gotcha", kind: "gotcha", text: "bun test ignores the TOML timeout." }),
    );
    await repo.commitAll("knowledge");
    const report = pass();

    expect(report.archived).toEqual([]);
    expect(report.protectedBytes).toBeUndefined();
    expect(statuses(repo).filter(([id]) => id.startsWith("useful"))).toEqual([
      ["useful-fact", "active", null],
      ["useful-gotcha", "active", null],
    ]);
  });

  test("refuses a decision note the same way and accepts a fact, pattern or gotcha past the budget", () => {
    const rule = "Every package keeps its own changelog file.";
    const decision = "Releases go out from the develop branch only.";
    configure(repo, { maxBytes: 80, maxEntryBytes: 80 });
    addEntries(repo, entry({ id: "rule", kind: "constraint", text: rule }));

    const error = refused(globalNote("decision", decision));

    expect(error._tag).toBe(OVER_BUDGET);
    expect(error.message).toBe(overBudget(bytes(rule, decision), 80));
    expect(statuses(repo)).toEqual([["rule", "active", null]]);
    for (const [kind, text] of [
      ["fact", "The fixture repository needs git on PATH."],
      ["pattern", "Spawn the CLI at the public boundary."],
      ["gotcha", "A lock file outlives a killed process."],
    ] as const) {
      const run = globalNote(kind, text);
      expect(run.exitCode, run.stderr).toBe(0);
    }
    expect(statuses(repo)).toHaveLength(4);
  });

  test("hints at a task note only when a task is active to hold it, and the hinted note is accepted", async () => {
    const rule = "Every package keeps its own changelog file.";
    const decision = "Releases go out from the develop branch only.";
    configure(repo, { maxBytes: 80, maxEntryBytes: 80 });
    addEntries(repo, entry({ id: "rule", kind: "constraint", text: rule }));

    const outside = refused(globalNote("decision", decision));

    expect(outside._tag).toBe(OVER_BUDGET);
    expect(outside.hint).toStartWith("No task is active, so ask a person");
    expect(outside.hint).toContain(ASK_A_PERSON);
    expect(outside.hint).not.toContain("--archive");

    await startedTask(repo, FIELDS);
    const inside = refused(globalNote("decision", decision));

    expect(inside._tag).toBe(OVER_BUDGET);
    expect(inside.hint).toStartWith("Keep the rule as a task note with 'ari note \"<text>\"'");
    expect(inside.hint).toContain(ASK_A_PERSON);
    const kept = ari(repo, "note", decision, "--json");
    expect(kept.exitCode, kept.stderr).toBe(0);
    expect(statuses(repo)).toEqual([["rule", "active", null]]);
  });

  test("accepts a fact note at the budget, and the next pass archives the oldest unused fact instead of the new one", () => {
    const oldest = "Lefthook runs Biome on the staged files before every commit.";
    const middle = "The release workflow bootstraps npm into a temporary directory.";
    const rule = "Tests never contact real GitHub services.";
    const fresh = "Snapshots live in the worktree's git directory.";
    const maxBytes = bytes(oldest, middle, rule) + SLACK;
    configure(repo, { maxBytes, maxEntryBytes: 100 });
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "old-fact", text: oldest }),
      entry({ created: "2026-02-01", id: "mid-fact", text: middle }),
      entry({ created: "2026-01-01", id: "rule", kind: "constraint", text: rule }),
    );
    expect(pass().archived).toEqual([]);

    const note = ariJson<{ entry: { id: string } }>(repo, "note", "--global", fresh);
    expect(note.exitCode, note.stderr).toBe(0);
    const report = pass();

    expect(report.archived).toEqual([{ id: "old-fact", reason: "budget", supersededBy: null }]);
    expect(report.activeBytes).toBeLessThanOrEqual(maxBytes);
    expect(
      statuses(repo)
        .filter(([, status]) => status === "active")
        .map(([id]) => id),
    ).toEqual(["mid-fact", note.data.entry.id, "rule"].sort());
  });

  test("lets two concurrent constraint notes take the last free bytes only once", async () => {
    configure(repo, { maxBytes: 100, maxEntryBytes: 100 });
    addEntries(repo, entry({ id: "rule", kind: "constraint", text: "Tests never contact real GitHub services." }));
    const texts = ["Every check runs without inherited git state.", "Every record is written under its own lock."];

    const runs = await Promise.all(
      texts.map((text) => ariProcess(repo, ["note", "--global", "--kind", "constraint", text, "--json"])),
    );

    expect(runs.map((run) => run.exitCode).sort()).toEqual([0, 1]);
    const loser = runs.find((run) => run.exitCode === 1);
    expect(loser === undefined ? null : refused(loser)._tag).toBe(OVER_BUDGET);
    expect(statuses(repo)).toHaveLength(2);
  });

  test("checks the budget only once it holds the knowledge ids lock", async () => {
    const rule = "Tests never contact real GitHub services.";
    const text = "Every record is written under its own lock.";
    configure(repo, { maxBytes: 60, maxEntryBytes: 60 });
    addEntries(repo, entry({ id: "rule", kind: "constraint", text: rule }));
    const state = await stateDirectory(repo.root);

    const waited = refused(withKnowledgeIdsLock(state, () => globalNote("constraint", text)));

    expect(waited._tag).not.toBe(OVER_BUDGET);
    expect(waited.message).toContain(LOCK_WAIT);
    expect(statuses(repo)).toEqual([["rule", "active", null]]);
    expect(refused(globalNote("constraint", text)).message).toBe(overBudget(bytes(rule, text), 60));
  });

  test("never refuses a person's answer for the budget", async () => {
    configure(repo, { maxBytes: 60, maxEntryBytes: 60 });
    addEntries(
      repo,
      entry({ id: "rule", kind: "constraint", text: "Every package keeps its own changelog and version file." }),
    );
    const id = await startedTask(repo, FIELDS);
    await expectOk(repo, ["task", id, "--block", "Which format?"]);

    const answered = await ariJsonAsync<{ knowledgeId: string; status: string }>(repo, [
      "approve",
      id,
      "--answer",
      "Plain text answers suffice.",
    ]);

    expect(answered.status).toBe("active");
    expect(statuses(repo)).toContainEqual([answered.knowledgeId, "active", null]);
  });
});

describe("the knowledge budget in the sleep pass", () => {
  test("archives nothing for a budget that constraints and decisions alone exceed, and reports their bytes", () => {
    const rule = "Every package keeps its own changelog file and its own version.";
    const decision = "Releases go out from the develop branch only, never by hand.";
    configure(repo, { maxBytes: 100, maxEntryBytes: 100 });
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "rule", kind: "constraint", text: rule }),
      entry({ created: "2026-01-01", id: "choice", kind: "decision", text: decision }),
      entry({ created: "2026-01-01", id: "fact", text: "Bun runs every script here." }),
      entry({ created: "2026-01-01", id: "gotcha", kind: "gotcha", text: "bun test ignores the TOML timeout." }),
    );
    const protectedBytes = bytes(rule, decision);

    const preview = ari(repo, "memory", "--sleep", "--dry-run");
    const report = pass();

    expect(report.archived).toEqual([]);
    expect(report.protectedBytes).toBe(protectedBytes);
    expect(report.maxBytes).toBe(100);
    expect(statuses(repo).every(([, status]) => status === "active")).toBe(true);
    expect(preview.stdout).toContain(
      `Constraints and decisions alone hold ${protectedBytes} bytes, over knowledge.maxBytes (100), so the pass archived nothing for the budget; a person archives a constraint or decision, or raises knowledge.maxBytes`,
    );
  });

  test("ari doctor names the bytes of constraints and decisions that alone exceed the budget, and asks a person instead of a pass", () => {
    const rule = "Every package keeps its own changelog file and its own version.";
    const decision = "Releases go out from the develop branch only, never by hand.";
    const fact = "Bun runs every script here.";
    configure(repo, { maxBytes: 100, maxEntryBytes: 100 });
    addEntries(
      repo,
      entry({ id: "rule", kind: "constraint", text: rule }),
      entry({ id: "choice", kind: "decision", text: decision }),
      entry({ id: "fact", text: fact }),
    );

    const run = ariJson<DoctorReport>(repo, "doctor");

    expect(run.data.checks.find((check) => check.name === "knowledge size")).toEqual({
      detail: `${bytes(rule, decision, fact)} of 100 bytes of active knowledge: over the budget, and constraints and decisions alone hold ${bytes(rule, decision)} bytes, so the sleep pass archives nothing for it`,
      hint: "A person archives a constraint or decision, or raises knowledge.maxBytes in .ari/config.json",
      name: "knowledge size",
      status: "warn",
    });
  });

  test("still trims unprotected entries by utility, then age, without protectedBytes in the report", () => {
    configure(repo, { maxBytes: 80, maxEntryBytes: 80 });
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "choice", kind: "decision", text: "Decide with the whole team." }),
      entry({ created: "2026-01-01", id: "older-fact", text: "Lefthook formats the staged files." }),
      entry({ created: "2026-02-01", id: "newer-fact", text: "Releases run on the macOS runners." }),
    );

    const report = pass();

    expect(report.archived).toEqual([{ id: "older-fact", reason: "budget", supersededBy: null }]);
    expect(Object.keys(report).sort()).toEqual([
      "activeBytes",
      "archived",
      "candidates",
      "ledger",
      "maxBytes",
      "pruned",
    ]);
  });
});

describe("the knowledge budget in proposals", () => {
  test("a sleep proposal may not grow constraints and decisions past the budget, but may add facts or shrink them", async () => {
    const task = await seedProposalFixture(repo);
    configure(repo, { maxBytes: 60, maxEntryBytes: 60 });
    const rule = "Never publish by hand.";
    const promoted = "Notes need a task to hold them until they are promoted.";
    const constraint = writeProposal(repo, {
      promotions: [{ entry: { kind: "constraint", text: promoted }, notes: [0], task }],
    });
    const problem = `the proposal would take the active constraints and decisions to ${bytes(rule, promoted)} bytes, over knowledge.maxBytes (60)`;
    const before = statuses(repo);

    expect(refused(ari(repo, "memory", "--sleep", "--apply", constraint, "--dry-run", "--json")).message).toContain(
      problem,
    );
    expect(refused(ari(repo, "memory", "--sleep", "--apply", constraint, "--json")).message).toContain(problem);
    expect(statuses(repo)).toEqual(before);

    const fact = writeProposal(repo, { promotions: [{ entry: { kind: "fact", text: promoted }, notes: [0], task }] });
    const facts = ari(repo, "memory", "--sleep", "--apply", fact, "--json");
    expect(facts.exitCode, facts.stdout).toBe(0);

    addEntries(
      repo,
      entry({ id: "big-decision", kind: "decision", text: "Every release needs a signed tag and a changelog." }),
    );
    const shrink = writeProposal(repo, {
      merges: [
        { entry: { kind: "decision", text: "Every release needs a signed tag and notes." }, replace: ["big-decision"] },
      ],
    });
    const shrunk = ari(repo, "memory", "--sleep", "--apply", shrink, "--force", "--json");
    expect(shrunk.exitCode, shrunk.stdout).toBe(0);
    expect(statuses(repo)).toContainEqual(["big-decision", "archived", "every-release-needs-a-signed-tag"]);
  });

  test("an import proposal may not take the committed constraints and decisions past the budget", async () => {
    turnAutoMemoryOff(repo);
    configure(repo, { maxBytes: 50, maxEntryBytes: 50 });
    const rule = "Never publish by hand.";
    const imported = "Run the whole suite before a commit.";
    addEntries(repo, entry({ id: "rule", kind: "constraint", text: rule }));
    await repo.commitAll("knowledge");
    const shas = writeMemory(projectMemory(repo), { "feedback_testing.md": { body: imported, type: "feedback" } });
    const proposal = (kind: string): string =>
      writeImport(repo, {
        entries: [{ from: [shas["feedback_testing.md"]], kind, local: false, text: imported }],
        source: "claude",
      });
    const problem = `the proposal would take the committed constraints and decisions to ${bytes(rule, imported)} bytes, over knowledge.maxBytes (50)`;

    expect(
      refused(ari(repo, "memory", "--import", "--apply", proposal("constraint"), "--dry-run", "--json")).message,
    ).toContain(problem);
    expect(refused(ari(repo, "memory", "--import", "--apply", proposal("constraint"), "--json")).message).toContain(
      problem,
    );
    expect(statuses(repo)).toEqual([["rule", "active", null]]);

    const applied = ari(repo, "memory", "--import", "--apply", proposal("fact"), "--json");
    expect(applied.exitCode, applied.stdout).toBe(0);
  });
});
