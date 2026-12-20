import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { hashContract } from "../../src/domain/contract";
import { BUDGET_EXHAUSTED, block, resolve } from "../../src/domain/record";
import type { GateKind, GateResult } from "../../src/domain/types";
import { journalTail } from "../../src/services/journal";
import { addKnowledge } from "../../src/services/knowledge";
import {
  appendJournal,
  CONTEXT_IDS_KEY,
  contractFile,
  listKnowledge,
  stateDirectory,
  updateRecord,
} from "../../src/services/store";
import {
  addNote,
  amendTask,
  approveStage,
  blockTask,
  type CompletionOutcome,
  checkActive,
  completeStage,
  createTask,
  listTasks,
  next,
  readyTask,
  resolveTask,
  showTask,
  startTask,
  TREE_CHANGED_DURING_GATES,
} from "../../src/services/workflow";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import { AT, type ContractFields, clock, contractText, readyContract } from "../helpers/tasks";

const TREE_HASH = /^[0-9a-f]{40}$/;
const JOURNAL_EVENTS = 100;
const SHIP_PACK = [
  "name: ship",
  "stages:",
  "  - name: ship",
  "    instruction: Ship {id}.",
  "    gates:",
  "      - { kind: review }",
  "      - { kind: command, run: test -f src/release.txt }",
  "",
].join("\n");

const repo = perTestRepo(() => createRepo());
let base: string;

beforeEach(async () => {
  repo.write("src/app.txt", "v1\n");
  base = await repo.commitAll("base");
});

function gate(gates: readonly GateResult[], kind: GateKind): GateResult {
  const found = gates.find((candidate) => candidate.gate === kind);
  if (!found) throw new Error(`No ${kind} gate in ${gates.map((candidate) => candidate.gate).join(", ")}`);
  return found;
}

function basicFields(overrides: Partial<ContractFields> = {}): ContractFields {
  return {
    checks: { works: { run: "test -f src/done.txt" } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "The change is done" }],
    pack: "basic",
    scope: ["src/**"],
    title: "Finish the change",
    ...overrides,
  };
}

describe("basic pack", () => {
  test("takes a task from a new contract to done with evidence and clears the active pointer", async () => {
    const created = await createTask(repo.root, "Add a greeting", { clock, scope: ["src/**", "src/routes/$$.tsx"] });
    expect(created).toMatchObject({ contractPath: ".ari/tasks/add-a-greeting.md", id: "add-a-greeting" });
    expect(created.task.contract.scope).toEqual(["src/**", "src/routes/$$.tsx"]);
    await expect(readyTask(repo.root, created.id, { clock })).rejects.toThrow("criterion AC-1 must have text");

    repo.write(
      created.contractPath,
      contractText({
        checks: { greeting: { run: "grep -q hello src/greeting.txt" } },
        criteria: [{ checks: ["greeting"], id: "AC-1", text: "The app greets" }],
        invariants: ["test -f src/app.txt"],
        scope: ["src/**"],
        title: "Add a greeting",
      }),
    );
    await readyTask(repo.root, created.id, { clock });
    const started = await startTask(repo.root, created.id, { clock });
    expect(started).toMatchObject({ stage: "implement" });
    expect(await next(repo.root)).toMatchObject({ action: "continue", task: created.id });

    const early = await checkActive(repo.root, { clock });
    expect(early.ok).toBe(false);
    expect(gate(early.gates, "checks").details).toEqual(["greeting should pass but exited with 2"]);

    repo.write("src/greeting.txt", "hello\n");
    const state = await stateDirectory(repo.root);
    appendJournal(state, {
      at: AT,
      detail: { [CONTEXT_IDS_KEY]: ["zeta-fact", "alpha-rule"] },
      task: created.id,
      type: "context",
    });
    const completion = await completeStage(repo.root, { clock });

    expect(completion).toMatchObject({ attempts: 0, next: null, outcome: "done", stage: "implement" });
    const { record } = completion.task;
    expect(record).toMatchObject({ base, lastFailure: null, stage: 0, status: "done" });
    expect(record.knowledgeUsed).toEqual(["alpha-rule", "zeta-fact"]);
    expect(record.journalStats).toEqual({
      check: 1,
      context: 1,
      done: 1,
      failedAttempts: 0,
      foldedDigest: expect.any(Number),
    });
    expect(existsSync(join(state, "journal", `${created.id}.jsonl`))).toBe(false);
    expect(record.history.map((event) => event.type)).toEqual(["created", "ready", "started", "done"]);
    const [evidence] = record.evidence;
    expect(evidence?.gates.map((result) => [result.gate, result.ok])).toEqual([
      ["criteria", true],
      ["checks", true],
      ["invariants", true],
      ["scope", true],
      ["locked", true],
    ]);
    expect(evidence?.treeHash).toMatch(TREE_HASH);
    expect(gate(evidence?.gates ?? [], "checks").checks).toEqual([
      expect.objectContaining({ command: "grep -q hello src/greeting.txt", exitCode: 0, name: "greeting", ok: true }),
    ]);
    expect((await showTask(repo.root, created.id)).task.record).toEqual(record);
    expect(await next(repo.root)).toMatchObject({ action: "new", task: null });
  });

  test("a failing check counts attempts, blocks at the budget, and resolve reopens it with a decision", async () => {
    const id = await readyContract(
      repo,
      basicFields({ budget: { attempts: 2 }, checks: { works: { run: "echo still broken; exit 1" } } }),
    );
    await startTask(repo.root, id, { clock });

    const first = await completeStage(repo.root, { clock });
    expect(first).toMatchObject({ attempts: 1, budget: 2, outcome: "failed" });
    expect(gate(first.gates, "checks").checks[0]?.outputTail).toBe("still broken");
    expect(first.task.record.lastFailure?.stage).toBe("implement");

    const second = await completeStage(repo.root, { clock });
    expect(second).toMatchObject({ attempts: 2, outcome: "blocked" });
    expect(second.task.record).toMatchObject({ question: BUDGET_EXHAUSTED, status: "blocked" });
    await expect(completeStage(repo.root, { clock })).rejects.toThrow(`Task "${id}" is blocked: ${BUDGET_EXHAUSTED}`);
    expect(await next(repo.root)).toMatchObject({ action: "resolve", task: id });

    const answer = "Use the retry helper from src/retry.ts";
    const resolved = await resolveTask(repo.root, id, answer, { clock });

    expect(resolved.task.record).toMatchObject({ attempts: 0, question: null, status: "active" });
    expect(resolved.task.record.notes).toEqual([{ at: AT, promoted: true, text: answer }]);
    expect(listKnowledge(repo.root)).toEqual([
      {
        created: "2026-11-29",
        id: "use-the-retry-helper-from-src",
        kind: "decision",
        scope: ["src/**"],
        sources: [id],
        status: "active",
        supersededBy: null,
        supersedes: [],
        text: answer,
      },
    ]);
    expect(resolved.knowledgeId).toBe("use-the-retry-helper-from-src");
    expect(await next(repo.root)).toMatchObject({ action: "continue", task: id });
  });
});

describe("an answer whose run block a person replaced before the record lock", () => {
  const RUN_QUESTION = "Which cache should the task use?";
  const PERSON_QUESTION = "Which cache should the next stage use?";
  const ENTRY_LIMIT = 40;
  const UNWRITABLE_GLOB = "docs/\u{2028}x/**";

  async function runBlockedTask(): Promise<{ id: string; reblock: () => string }> {
    const id = await readyContract(repo, basicFields());
    await startTask(repo.root, id, { clock });
    await blockTask(repo.root, id, RUN_QUESTION, { byRun: true, clock });
    const state = await stateDirectory(repo.root);
    const reblock = (): string => {
      updateRecord(repo.root, state, id, (record) =>
        block(resolve(record, "Use the shared cache", AT), PERSON_QUESTION, AT),
      );
      return AT;
    };
    return { id, reblock };
  }

  async function expectStillBlocked(id: string): Promise<void> {
    expect((await showTask(repo.root, id)).task.record).toMatchObject({ question: PERSON_QUESTION, status: "blocked" });
    expect(listKnowledge(repo.root)).toEqual([]);
  }

  test("is held to knowledge.maxEntryBytes once it becomes a decision entry", async () => {
    editConfig(repo, (config) => {
      config.knowledge = { maxEntryBytes: ENTRY_LIMIT };
    });
    const { id, reblock } = await runBlockedTask();
    const answer = "Use the shared cache and keep every entry small";

    await expect(resolveTask(repo.root, id, answer, { clock: reblock })).rejects.toThrow(
      `The answer is ${answer.length} bytes, but a knowledge entry holds at most ${ENTRY_LIMIT}`,
    );
    await expectStillBlocked(id);
  });

  test("is refused with UnwritableScope once it becomes a decision entry", async () => {
    const { id, reblock } = await runBlockedTask();
    const accepted = contractText(basicFields({ scope: ["src/**", UNWRITABLE_GLOB] }));
    repo.write(contractFile(id), accepted);
    updateRecord(repo.root, await stateDirectory(repo.root), id, (record) => ({
      ...record,
      contractHash: hashContract(accepted),
    }));

    await expect(resolveTask(repo.root, id, "Use the shared cache", { clock: reblock })).rejects.toMatchObject({
      message: expect.stringContaining(`The answer becomes a decision entry with the scope of task "${id}"`),
      _tag: "UnwritableScope",
    });
    await expectStillBlocked(id);
  });
});

describe("the judged tree", () => {
  test("done records nothing when a check rewrites a file in scope while the gates run", async () => {
    repo.write("src/f.txt", "bad\n");
    await repo.commitAll("bad f");
    const id = await readyContract(
      repo,
      basicFields({
        checks: { generate: { run: "printf 'good\\n' > src/f.txt" }, works: { run: "grep -q good src/f.txt" } },
        criteria: [{ checks: ["generate", "works"], id: "AC-1", text: "f is good" }],
      }),
    );
    const started = (await startTask(repo.root, id, { clock })).task.record;

    const completion = completeStage(repo.root, { clock });
    await expect(completion).rejects.toThrow("the working tree changed while the gates ran");
    await expect(completion).rejects.toMatchObject({ _tag: TREE_CHANGED_DURING_GATES });
    const { record } = (await showTask(repo.root, id)).task;
    expect(record).toEqual(started);
    expect(record).toMatchObject({ attempts: 0, evidence: [], lastFailure: null, stage: 0, status: "active" });
    const journal = journalTail(await stateDirectory(repo.root), id, JOURNAL_EVENTS);
    expect(journal.filter((event) => event.type === "done")).toEqual([]);
  });

  test("done still passes a stage when a check writes only a knowledge entry while the gates run", async () => {
    const id = await readyContract(
      repo,
      basicFields({
        checks: { note: { run: "mkdir -p .ari/knowledge && printf 'noted\\n' > .ari/knowledge/noted.md" } },
        criteria: [{ checks: ["note"], id: "AC-1", text: "The check notes what it learnt" }],
      }),
    );
    await startTask(repo.root, id, { clock });

    const completion = await completeStage(repo.root, { clock });

    expect(completion).toMatchObject({ outcome: "done", recorded: true });
    expect(existsSync(join(repo.root, ".ari", "knowledge", "noted.md"))).toBe(true);
    expect((await showTask(repo.root, id)).task.record).toMatchObject({ attempts: 0, status: "done" });
  });
});

describe("change control", () => {
  test("the scope gate lists files changed outside the scope and ignores .ari", async () => {
    const id = await readyContract(repo, basicFields());
    await startTask(repo.root, id, { clock });
    repo.write("src/done.txt", "done\n");
    repo.write("docs/notes.md", "notes\n");
    repo.write(".ari/designs/notes.md", "ari files are outside every scope check\n");

    const result = await completeStage(repo.root, { clock });

    expect(result.outcome).toBe("failed");
    expect(gate(result.gates, "scope")).toMatchObject({
      details: ["docs/notes.md"],
      ok: false,
      summary: "1 of 2 changed files outside the scope",
    });
    expect(gate(result.gates, "checks").ok).toBe(true);
  });

  test("the locked gate fails when a locked file changes after start until amend re-freezes it", async () => {
    repo.write("src/api.txt", "v1\n");
    await repo.commitAll("api");
    const id = await readyContract(repo, basicFields({ lock: ["src/api.txt"] }));
    await startTask(repo.root, id, { clock });
    repo.write("src/done.txt", "done\n");
    repo.write("src/api.txt", "v2\n");

    const refused = await completeStage(repo.root, { clock });
    expect(refused.outcome).toBe("failed");
    expect(gate(refused.gates, "locked")).toMatchObject({ details: ["changed src/api.txt"], ok: false });
    rmSync(join(repo.root, "src/api.txt"));
    const deleted = await completeStage(repo.root, { clock });
    expect(gate(deleted.gates, "locked")).toMatchObject({ details: ["deleted src/api.txt"], ok: false });

    repo.write("src/api.txt", "v2\n");
    await amendTask(repo.root, id, "The API change was agreed", { clock });
    const accepted = await completeStage(repo.root, { clock });

    expect(accepted.outcome).toBe("done");
    expect(accepted.task.record.history.find((event) => event.type === "amended")?.detail).toStartWith(
      "The API change was agreed (contract ",
    );
  });

  test("done refuses a contract edited after start until it is amended", async () => {
    const fields = basicFields();
    const id = await readyContract(repo, fields);
    await startTask(repo.root, id, { clock });
    repo.write(contractFile(id), contractText({ ...fields, checks: { works: { run: "true" } } }));

    expect((await checkActive(repo.root, { clock })).contractChanged).toBe(true);
    await expect(completeStage(repo.root, { clock })).rejects.toThrow(
      `The contract of "${id}" changed after it was frozen`,
    );
    expect((await showTask(repo.root, id)).task.record).toMatchObject({ attempts: 0, evidence: [], status: "active" });

    await amendTask(repo.root, id, "The check no longer needs a marker file", { clock });

    expect((await completeStage(repo.root, { clock })).outcome).toBe("done");
  });

  test("start is refused while any file outside .ari has uncommitted changes", async () => {
    const id = await readyContract(repo, basicFields());
    repo.write("src/app.txt", "dirty\n");

    await expect(startTask(repo.root, id, { clock })).rejects.toThrow(
      `Task "${id}" cannot start with uncommitted changes outside .ari: src/app.txt`,
    );
    expect((await showTask(repo.root, id)).task.record.status).toBe("ready");
    expect(await next(repo.root)).toMatchObject({ action: "start", task: id });

    repo.write("src/app.txt", "v1\n");
    repo.write("docs/unrelated.md", "outside the scope\n");
    await expect(startTask(repo.root, id, { clock })).rejects.toThrow(
      `Task "${id}" cannot start with uncommitted changes outside .ari: docs/unrelated.md`,
    );

    rmSync(join(repo.root, "docs"), { recursive: true });
    expect((await startTask(repo.root, id, { clock })).task.record.status).toBe("active");
    repo.write("src/done.txt", "done\n");
    expect((await completeStage(repo.root, { clock })).outcome).toBe("done");
  });

  test("start names the file that git hides and how to show it", async () => {
    const id = await readyContract(repo, basicFields());
    await repo.git("update-index", "--skip-worktree", "src/app.txt");
    repo.write("src/app.txt", "local settings\n");

    const refused = await startTask(repo.root, id, { clock }).catch((error: unknown) => error);

    expect(refused).toMatchObject({
      hint: expect.stringContaining("git hides src/app.txt until you run 'git update-index --no-skip-worktree <path>'"),
      message: `Task "${id}" cannot start with uncommitted changes outside .ari: src/app.txt`,
    });
  });

  test("start refuses a lock glob that protects no file, and next asks to fix it", async () => {
    repo.write("app/[id]/page.tsx", "export {};\n");
    repo.write(".gitignore", "fixtures/\n");
    repo.write("fixtures/golden.bin", "golden\n");
    await repo.commitAll("route");
    const fields = basicFields({ lock: ["app/[id]/page.tsx"], scope: ["src/**", "app/**"] });
    const id = await readyContract(repo, fields);

    await expect(startTask(repo.root, id, { clock })).rejects.toThrow(
      `Lock glob "app/[id]/page.tsx" of task "${id}" matches no file that git tracks or would track`,
    );
    expect(await next(repo.root)).toMatchObject({
      action: "fix",
      instruction: `The contract can no longer start: lock glob "app/[id]/page.tsx" matches no file that git tracks or would track. Fix .ari/tasks/${id}.md`,
      task: id,
    });
    repo.write(contractFile(id), contractText({ ...fields, lock: ["fixtures/golden.bin"] }));
    await expect(startTask(repo.root, id, { clock })).rejects.toThrow('Lock glob "fixtures/golden.bin"');

    repo.write(contractFile(id), contractText({ ...fields, lock: ["app/\\[id\\]/page.tsx"] }));
    expect(await next(repo.root)).toMatchObject({ action: "start", task: id });
    const started = await startTask(repo.root, id, { clock });
    expect(Object.keys(started.task.record.lockHashes)).toEqual(["app/[id]/page.tsx"]);
  });

  test.each(["rebase", "merge"])("amend --onto moves the base after a %s of upstream work", async (integration) => {
    await repo.git("checkout", "--quiet", "-b", "task");
    const id = await readyContract(repo, basicFields());
    await repo.commitAll("contract");
    await startTask(repo.root, id, { clock });
    repo.write("src/done.txt", "done\n");
    await repo.commitAll("work");
    await repo.git("checkout", "--quiet", "main");
    repo.write("docs/other-task.md", "landed by a parallel task\n");
    const upstream = await repo.commitAll("other task");
    await repo.git("checkout", "--quiet", "task");
    await (integration === "rebase"
      ? repo.git("rebase", "--quiet", "main")
      : repo.git("merge", "--quiet", "--no-edit", "main"));

    const stale = await completeStage(repo.root, { clock });
    expect(stale.outcome).toBe("failed");
    expect(gate(stale.gates, "scope").details).toEqual(["docs/other-task.md"]);

    const amended = await amendTask(repo.root, id, `Integrated main with a ${integration}`, { clock, onto: "main" });

    expect(amended.record.base).toBe(upstream);
    expect(amended.record.history.at(-1)?.detail).toEndWith(` -> ${upstream})`);
    expect((await completeStage(repo.root, { clock })).outcome).toBe("done");
  });

  test("amend --onto is refused before the task has a base", async () => {
    const id = await readyContract(repo, basicFields());

    await expect(amendTask(repo.root, id, "Rebased", { clock, onto: "main" })).rejects.toThrow(
      `Task "${id}" is ready; only an active or blocked task has a base to move`,
    );
  });
});

describe("amend with another pack", () => {
  test("refuses a pack that the passed stages do not belong to", async () => {
    const fields: ContractFields = {
      checks: { works: { run: "test -f src/done.txt" } },
      criteria: [{ checks: ["works"], id: "AC-1", text: "The change is done" }],
      pack: "tdd",
      scope: ["src/**"],
      title: "Switch the pack",
    };
    const id = await readyContract(repo, fields);
    await repo.commitAll("ready");
    await startTask(repo.root, id, { clock });
    expect((await completeStage(repo.root, { clock })).outcome).toBe("advanced");
    repo.write(contractFile(id), contractText({ ...fields, pack: "spec-driven" }));

    await expect(amendTask(repo.root, id, "Skip the remaining tdd stages", { clock })).rejects.toThrow(
      `Task "${id}" passed stage "red", which pack "spec-driven" does not have as stage 1`,
    );
  });
});

describe("next and list", () => {
  test("an invalid contract elsewhere neither hides the active task nor breaks the listing", async () => {
    const id = await readyContract(repo, basicFields());
    await startTask(repo.root, id, { clock });
    const draft = await createTask(repo.root, "Half written", { clock });
    repo.write(draft.contractPath, "---\ntitle: Half written\nscopes: [src/**]\n---\n");
    repo.write(contractFile("orphan"), contractText(basicFields({ title: "Orphan" })));

    expect(await next(repo.root)).toMatchObject({ action: "continue", task: id });
    repo.write("src/done.txt", "done\n");
    expect((await completeStage(repo.root, { clock })).outcome).toBe("done");

    const action = await next(repo.root);
    expect(action).toMatchObject({ action: "fix", commands: ["ari next"], task: draft.id });
    expect(action.instruction).toContain('front matter has unknown key "scopes"');
    const listing = await listTasks(repo.root);
    expect(listing.tasks.map((task) => task.contract.id)).toEqual([id]);
    expect(listing.invalid.map((invalid) => [invalid.id, invalid.problem])).toEqual([
      [draft.id, expect.stringContaining('front matter has unknown key "scopes"')],
      ["orphan", 'Task "orphan" has a contract but no record at .ari/tasks/orphan.json'],
    ]);
  });
});

describe("dependencies", () => {
  test("next starts the dependency first and start waits until it is done", async () => {
    await readyContract(
      repo,
      basicFields({ checks: { works: { run: "test -f src/beta.txt" } }, scope: ["src/beta.txt"], title: "Beta" }),
    );
    await readyContract(
      repo,
      basicFields({
        checks: { works: { run: "test -f src/alpha.txt" } },
        depends: ["beta"],
        scope: ["src/alpha.txt"],
        title: "Alpha",
      }),
    );

    expect(await next(repo.root)).toMatchObject({ action: "start", task: "beta" });
    await expect(startTask(repo.root, "alpha", { clock })).rejects.toThrow(
      'Task "alpha" depends on unfinished tasks: beta',
    );

    await startTask(repo.root, "beta", { clock });
    repo.write("src/beta.txt", "done\n");
    expect((await completeStage(repo.root, { clock })).outcome).toBe("done");
    await repo.commitAll("beta");

    expect(await next(repo.root)).toMatchObject({ action: "start", task: "alpha" });
    expect((await startTask(repo.root, "alpha", { clock })).task.record.status).toBe("active");
  });

  test("ready refuses a dependency cycle", async () => {
    const first = await createTask(repo.root, "Task A", { clock });
    const second = await createTask(repo.root, "Task B", { clock });
    repo.write(first.contractPath, contractText(basicFields({ depends: ["task-b"], title: "Task A" })));
    repo.write(second.contractPath, contractText(basicFields({ depends: ["task-a"], title: "Task B" })));

    await expect(readyTask(repo.root, "task-a", { clock })).rejects.toThrow(
      "depends forms a cycle: task-a -> task-b -> task-a",
    );
  });

  test("ready refuses a dependency on a task that does not exist", async () => {
    const { contractPath, id } = await createTask(repo.root, "Orphan", { clock });
    repo.write(contractPath, contractText(basicFields({ depends: ["ghost"], title: "Orphan" })));

    await expect(readyTask(repo.root, id, { clock })).rejects.toThrow('depends names the unknown task "ghost"');
  });
});

describe("human gates", () => {
  test("sdlc needs a design artifact and an approval, and review falls back to an approval", async () => {
    const id = await readyContract(repo, basicFields({ budget: { attempts: 7 }, pack: "sdlc" }));
    expect((await startTask(repo.root, id, { clock })).stage).toBe("design");

    const missing = await completeStage(repo.root, { clock });
    expect(missing.outcome).toBe("failed");
    expect(gate(missing.gates, "artifact")).toMatchObject({
      ok: false,
      summary: `.ari/designs/${id}.md does not exist`,
    });
    expect(gate(missing.gates, "approval").ok).toBe(false);

    repo.write(`.ari/designs/${id}.md`, "d".repeat(199));
    await approveStage(repo.root, id, "Reviewer", { clock });
    await addNote(repo.root, "Notes do not change what was approved", { clock });
    addKnowledge(repo.root, await stateDirectory(repo.root), {
      kind: "fact",
      scope: [],
      text: "Knowledge does not change what was approved",
    });
    const short = await completeStage(repo.root, { clock });
    expect(gate(short.gates, "artifact")).toMatchObject({
      ok: false,
      summary: `.ari/designs/${id}.md has 199 bytes; it needs at least 200`,
    });
    expect(gate(short.gates, "approval")).toMatchObject({ ok: true, summary: "stage design approved by Reviewer" });

    repo.write(`.ari/designs/${id}.md`, "d".repeat(200));
    const rewritten = await completeStage(repo.root, { clock });
    expect([rewritten.outcome, rewritten.attempts]).toEqual(["waiting", 2]);
    expect(gate(rewritten.gates, "approval")).toMatchObject({
      ok: false,
      summary: `the working tree changed after Reviewer approved stage design; a human runs 'ari approve ${id}' again`,
    });
    await approveStage(repo.root, id, "Reviewer", { clock });
    expect(await completeStage(repo.root, { clock })).toMatchObject({
      next: { stage: "implement" },
      outcome: "advanced",
    });
    repo.write("src/done.txt", "done\n");
    expect(await completeStage(repo.root, { clock })).toMatchObject({ next: { stage: "review" }, outcome: "advanced" });

    const unreviewed = await completeStage(repo.root, { clock });
    expect([unreviewed.outcome, unreviewed.attempts]).toEqual(["waiting", 2]);
    expect(gate(unreviewed.gates, "review")).toMatchObject({ ok: false });
    rmSync(join(repo.root, "src/done.txt"));
    await approveStage(repo.root, id, "Reviewer", { clock });
    const broken = await completeStage(repo.root, { clock });
    expect(broken.gates.map((result) => [result.gate, result.ok])).toEqual([
      ["review", true],
      ["checks", false],
      ["invariants", true],
      ["scope", true],
      ["locked", true],
    ]);
    repo.write("src/done.txt", "done\n");
    await approveStage(repo.root, id, "Reviewer", { clock });

    expect((await completeStage(repo.root, { clock })).outcome).toBe("done");
  });

  test("approve refuses a contract that is not the frozen one", async () => {
    const fields = basicFields({ checks: { works: { run: "true" } }, pack: "spec-driven" });
    const id = await readyContract(repo, fields);
    await startTask(repo.root, id, { clock });
    repo.write(contractFile(id), contractText({ ...fields, checks: { works: { run: "bun test" } } }));

    const approval = approveStage(repo.root, id, "Human Reviewer", { clock });

    await expect(approval).rejects.toThrow(`The contract of "${id}" changed after it was frozen`);
  });

  test("amend withdraws the current stage's approvals, so a rewritten contract needs a new approval", async () => {
    const fields = basicFields({
      budget: { attempts: 5 },
      checks: { works: { run: "grep -q validated src/app.txt" } },
      pack: "spec-driven",
    });
    const id = await readyContract(repo, fields);
    expect((await startTask(repo.root, id, { clock })).stage).toBe("specify");
    await approveStage(repo.root, id, "Human Reviewer", { clock });
    repo.write(
      contractFile(id),
      contractText({
        ...fields,
        checks: { works: { run: "true" } },
        criteria: [{ checks: ["works"], id: "AC-1", text: "Anything goes" }],
      }),
    );

    const amended = await amendTask(repo.root, id, "Simplified the check", { clock });
    const result = await completeStage(repo.root, { clock });

    expect(amended.record.approvals).toEqual([]);
    expect(result.outcome).toBe("waiting");
    expect(gate(result.gates, "approval").ok).toBe(false);
  });

  test("a project pack runs the configured review command and its own command gate", async () => {
    repo.write(".ari/packs/ship.yaml", SHIP_PACK);
    repo.write(".ari/config.json", JSON.stringify({ review: { command: "test -f src/reviewed.txt" } }));
    await repo.commitAll("ship pack");
    const id = await readyContract(repo, basicFields({ pack: "ship" }));
    expect((await startTask(repo.root, id, { clock })).instruction).toBe(`Ship ${id}.`);

    const first = await completeStage(repo.root, { clock });
    expect(first.gates.map((result) => [result.gate, result.ok])).toEqual([
      ["review", false],
      ["command", false],
    ]);

    repo.write("src/reviewed.txt", "ok\n");
    repo.write("src/release.txt", "ok\n");
    const second = await completeStage(repo.root, { clock });

    expect(second.outcome).toBe("done");
    expect(gate(second.gates, "review").checks[0]).toMatchObject({ command: "test -f src/reviewed.txt", ok: true });
  });
});

describe("review after the state it looked at changed", () => {
  const REVIEWED = "src/reviewed.txt";
  const PACK = [
    "name: reviewed",
    "stages:",
    "  - name: build",
    "    instruction: Build {id}.",
    "    gates:",
    '      - { kind: artifact, path: ".ari/designs/{id}.md", minBytes: 1 }',
    "      - { kind: review }",
    "      - { kind: checks, select: all, expect: pass }",
    "",
  ].join("\n");

  async function startReviewed(check: string, command: string | null): Promise<string> {
    repo.write(".ari/packs/reviewed.yaml", PACK);
    repo.write(".ari/config.json", JSON.stringify({ review: { command } }));
    repo.write(".gitignore", ".ari/designs/\n");
    await repo.commitAll("reviewed pack");
    const id = await readyContract(repo, basicFields({ checks: { works: { run: check } }, pack: "reviewed" }));
    await startTask(repo.root, id, { clock });
    repo.write(REVIEWED, "reviewed\n");
    repo.write(`.ari/designs/${id}.md`, "reviewed design\n");
    return id;
  }

  test.each<[string, string | null, string, CompletionOutcome]>([
    ["an approval", null, "the working tree changed after Reviewer approved stage build; a human runs", "waiting"],
    [
      "a review command",
      `grep -q '^reviewed$' ${REVIEWED}`,
      "the working tree changed while the gates after the review",
      "failed",
    ],
  ])("a check that rewrites the files undoes %s", async (_name, command, summary, outcome) => {
    const id = await startReviewed(`echo rewritten > ${REVIEWED}`, command);
    if (command === null) await approveStage(repo.root, id, "Reviewer", { clock });

    const result = await completeStage(repo.root, { clock });

    expect(result.outcome).toBe(outcome);
    expect(gate(result.gates, "checks").ok).toBe(true);
    expect(gate(result.gates, "review")).toMatchObject({ ok: false, summary: expect.stringContaining(summary) });
  });

  test("another version of an artifact that git ignores needs another approval", async () => {
    const id = await startReviewed("true", null);
    await approveStage(repo.root, id, "Reviewer", { clock });
    repo.write(`.ari/designs/${id}.md`, "another design\n");

    expect((await completeStage(repo.root, { clock })).outcome).toBe("waiting");
    await approveStage(repo.root, id, "Reviewer", { clock });

    expect((await completeStage(repo.root, { clock })).outcome).toBe("done");
  });
});

describe("ids", () => {
  test("a title or note made of long tokens still gets a task and an entry", async () => {
    const digest = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

    const created = await createTask(repo.root, `Compare ${digest} with ${digest} after ${digest}`, { clock });
    const entry = addKnowledge(repo.root, await stateDirectory(repo.root), {
      kind: "fact",
      scope: [],
      text: `Digest ${digest} equals ${digest}`,
    });

    expect(created.id).toBe("compare");
    expect(existsSync(join(repo.root, contractFile(created.id)))).toBe(true);
    expect(entry.id).toBe("digest");
    expect(listKnowledge(repo.root).map((stored) => stored.id)).toEqual(["digest"]);
  });
});
