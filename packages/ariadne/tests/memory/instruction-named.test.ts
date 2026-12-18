import { describe, expect, test } from "bun:test";
import type { KnowledgeListing } from "../../src/services/knowledge";
import { sleep } from "../../src/services/sleep";
import { applyProposal } from "../../src/services/sleep-apply";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { activeTask, addEntries, ari, ariJson, basicTask, entry, rejected, statuses, writeProposal } from "./helpers";

type Failure = { error: { _tag: string; hint: string } };
type Finished = { outcome: string; gates: { gate: string; ok: boolean; details: string[] }[] };

const FILE = ".ari/knowledge/claude.md";
const INSTRUCTION_NAMED = "KnowledgeInstructionName";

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

  test("cannot be retired by a sleep proposal", async () => {
    addEntries(repo, entry({ id: "claude", text: "Claude reviews the designs." }));
    const proposal = writeProposal(repo, { archive: ["claude"], merges: [], promotions: [] });

    const message = await rejected(() => applyProposal(repo.root, proposal));

    expect(message).toContain('archive[0] names "claude", whose file agent CLIs load as instructions');
  });
});
