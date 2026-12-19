import { describe, expect, test } from "bun:test";
import type { KnowledgeListing } from "../../src/services/knowledge";
import { sleep } from "../../src/services/sleep";
import { applyProposal } from "../../src/services/sleep-apply";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  activeTask,
  addEntries,
  ari,
  ariJson,
  basicTask,
  configure,
  entry,
  rejected,
  statuses,
  writeProposal,
} from "./helpers";

type Failure = { error: { _tag: string; hint: string; message: string } };
type Finished = { outcome: string; gates: { gate: string; ok: boolean; details: string[] }[] };
type Doctor = { checks: { name: string; status: string; detail: string }[] };
type Preview = { activeBytes: number; archived: { id: string; reason: string; supersededBy: string | null }[] };

const FILE = ".ari/knowledge/claude.md";
const INSTRUCTION_NAMED = "KnowledgeInstructionName";
const BUDGET = 300;
const LONG_RULE =
  `Never deploy on a Friday; ${"keep every release reversible and announce it to the on-call team. ".repeat(4)}`.trim();
const SHORT_FACT = "Use bun for every script.";
const DECISION = "Releases go out on Tuesdays only.";

function bytes(...texts: string[]): number {
  return texts.reduce((sum, text) => sum + Buffer.byteLength(text), 0);
}

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

describe("a knowledge entry that ari 0.10 named agents, claude or gemini", () => {
  test("stays readable, and ari refuses to archive it, so the active task's ari done stays in scope", async () => {
    addEntries(repo, entry({ id: "claude", kind: "decision", text: "Claude reviews the designs." }));
    await repo.commitAll("knowledge written by ari 0.10");
    const before = repo.read(FILE);
    expect(ariJson<KnowledgeListing>(repo, "memory").data.entries.map(({ id }) => id)).toEqual(["claude"]);
    await activeTask(repo, basicTask("Finish the change"));

    const archived = ariJson<Failure>(repo, "memory", "claude", "--archive", "--force");

    expect(archived.exitCode).toBe(1);
    expect(archived.data.error._tag).toBe(INSTRUCTION_NAMED);
    expect(archived.data.error.hint).toContain(`git mv ${FILE} .ari/knowledge/<new-id>.md`);
    expect(repo.read(FILE)).toBe(before);
    repo.write("src/done.txt", "done\n");
    const done = ariJson<Finished>(repo, "done");
    expect(done.data.gates.filter(({ ok }) => !ok)).toEqual([]);
    expect(done.exitCode).toBe(0);
  });

  test("refuses to unarchive one that an older sleep pass archived", async () => {
    addEntries(repo, entry({ id: "agents", status: "archived", text: "Agents run in worktrees." }));
    const before = repo.read(".ari/knowledge/agents.md");

    const restored = ariJson<Failure>(repo, "memory", "agents", "--unarchive");

    expect(restored.data.error._tag).toBe(INSTRUCTION_NAMED);
    expect(repo.read(".ari/knowledge/agents.md")).toBe(before);
    expect(ari(repo, "memory", "--all").exitCode).toBe(0);
  });

  test("is left alone by the sleep pass, which archives a newer duplicate of any other name", async () => {
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." }),
      entry({ created: "2026-02-01", id: "gemini", text: "the  build uses bun 1.4." }),
      entry({ created: "2026-02-01", id: "build-b", text: "The build uses Bun 1.4." }),
    );
    const before = repo.read(".ari/knowledge/gemini.md");

    const report = await sleep(repo.root);

    expect(report.archived).toEqual([{ id: "build-b", reason: "duplicate", supersededBy: "build-a" }]);
    expect(statuses(repo)).toEqual([
      ["build-a", "active", null],
      ["build-b", "archived", "build-a"],
      ["gemini", "active", null],
    ]);
    expect(repo.read(".ari/knowledge/gemini.md")).toBe(before);
  });

  test("counts towards the knowledge budget, so the pass archives other entries to make room", () => {
    configure(repo, { maxBytes: BUDGET, maxEntryBytes: BUDGET });
    addEntries(
      repo,
      entry({ id: "claude", kind: "constraint", text: LONG_RULE }),
      entry({ id: "use-bun-for-scripts", text: SHORT_FACT }),
    );
    const total = bytes(LONG_RULE, SHORT_FACT);

    const doctor = ariJson<Doctor>(repo, "doctor").data.checks.find(({ name }) => name === "knowledge size");
    const preview = ariJson<Preview>(repo, "memory", "--sleep", "--dry-run").data;
    const note = ariJson<Failure>(repo, "note", "--global", "--kind", "decision", DECISION);

    expect(total).toBeGreaterThan(BUDGET);
    expect(doctor).toMatchObject({ detail: `${total} of ${BUDGET} bytes of active knowledge: over the budget` });
    expect(preview.archived).toEqual([{ id: "use-bun-for-scripts", reason: "budget", supersededBy: null }]);
    expect(preview.activeBytes).toBe(bytes(LONG_RULE));
    expect(note.data.error._tag).toBe("KnowledgeOverBudget");
    expect(note.data.error.message).toContain(`would hold ${bytes(LONG_RULE, DECISION)} bytes`);
  });

  test("leaves the other entries when it and the constraints and decisions alone exceed the budget", () => {
    configure(repo, { maxBytes: BUDGET, maxEntryBytes: BUDGET });
    addEntries(
      repo,
      entry({ id: "claude", text: LONG_RULE }),
      entry({ id: "ship-on-tuesdays", kind: "decision", text: DECISION }),
      entry({ id: "use-bun-for-scripts", text: SHORT_FACT }),
    );
    const kept = bytes(LONG_RULE, DECISION);

    const doctor = ariJson<Doctor>(repo, "doctor").data.checks.find(({ name }) => name === "knowledge size");
    const preview = ariJson<Preview>(repo, "memory", "--sleep", "--dry-run").data;

    expect(kept).toBeGreaterThan(BUDGET);
    expect(preview.archived).toEqual([]);
    expect(preview.activeBytes).toBe(bytes(LONG_RULE, DECISION, SHORT_FACT));
    expect(doctor?.detail).toContain(
      `and constraints, decisions and entries named agents, claude or gemini hold ${kept} bytes, so the sleep pass archives nothing for it`,
    );
  });

  test("cannot be retired by a sleep proposal", async () => {
    addEntries(repo, entry({ id: "claude", text: "Claude reviews the designs." }));
    const proposal = writeProposal(repo, { archive: ["claude"], merges: [], promotions: [] });

    const message = await rejected(() => applyProposal(repo.root, proposal));

    expect(message).toContain('archive[0] names "claude", whose file agent CLIs load as instructions');
  });
});
