# Keep the sleep pass out of ari done and decay only on measured use

## Problem

After almost every `ari done` the automatic sleep pass rewrites about twenty committed files under `.ari/knowledge/` that the agent never touched. Every agent then has to run `ari memory --sleep --undo` before it commits, or the task's pull request carries unrelated memory churn; and because the undo restores the files, the next `ari done` archives the same entries again, so the loop never ends.

Measured on this repository (a clone of `origin/develop`, the pass from the source): one `ari memory --sleep` changes 23 files, each by exactly one line, `status: "active"` to `status: "archived"`, all with reason `decay`. It is no reformat and no timestamp: the pass is right by its own rule and wrong by its evidence. Decay archives a `fact`, `pattern` or `gotcha` that none of the last `knowledge.decayAfterTasks` (25) done tasks used, and a task credits a use only through the `context` journal events that `ari context`, the session start and a run prompt write. Of the 98 done tasks here, 78 never built a context pack (`journalStats` has no `context` count and `knowledgeUsed` is empty), while every task that did build one used 4 to 49 entries. The 25 most recent done tasks include only two that read knowledge, so "unused by the last 25 tasks" means "unmeasured", and decay retires entries that nobody had a chance to use.

## Context

- `services/run-loop.ts` `finishStage` runs `sleep(root)` whenever `completeStage` reports `done` (outside `ARI_RUN`), for `ari done` (`services/documents.ts` `doneDocument`) and for every settle of an attended `ari run`; its report becomes the `sleep` key of the done JSON, and a failure becomes a warning.
- `completeStage` in `services/workflow.ts` already folds the finished task's own journal into its record (`withJournalStats`, `knowledgeUsed`) and removes that journal, so the pass inside `done` only ever touches other tasks' journals and the shared knowledge, never the task being recorded.
- The pass also runs from the `pre-compact` hook when it has work of its own (`sleepWhenPending`: a done task with a journal, or knowledge over budget), from the `stop` hook with `knowledge.sleepOnStop`, and on demand with `ari memory --sleep`; `ari doctor`'s `sleep` check and `ari memory --sleep --if-due` report when it is due. None of that changes.
- `services/sleep.ts` `decay` takes `doneTasks(tasks).slice(0, decayAfterTasks)` and archives the unprotected decaying kinds that none of them credits; `services/sleep-usage.ts` holds `doneTasks` and `creditedUses`, which the budget step and the rehearsal share.
- Knowledge consulted:
- only-ari-s-state-and-configuration: `.ari/knowledge/` files are exempt from task scopes, which is why the pass's writes slip into a task's commit without any gate noticing.
- the-command-drift-test-reads-every: every backticked `ari ...` span in the docs must name a live command and declared options, so the doc changes must use only real forms.
- ari-freezes-contracthash-at-ari-task: the contract is frozen at `--start`, so every test this change edits is in the scope from the start.
- the-configured-design-stage-review-agent: the review agent sometimes prints prose before its verdict; an unavailable verdict means running `ari done` again, not changing the design.

## Options

1. **Keep the pass in `ari done`, make agents commit it separately.** Costs nothing in code, but the churn stays in every worktree and the undo loop stays, and the decayed entries are still wrong.
2. **Run the pass in `ari done` only when it is due (`sleepWhenPending`).** Removes some passes, but the due signal ignores decay and duplicates, so a due pass (a stale journal, the budget) still rewrites the same unrelated files inside the task's change; and the wrong decay remains.
3. **Take the pass out of `ari done` and the run's settles, and make decay count only tasks that read knowledge.** Recording a task then writes only that task's record and journal; consolidation happens where a person or agent asks for it (`ari memory --sleep`, a change of its own) or where the hooks already run it. Decay keeps its rule but judges by evidence: a done task enters the window only when it built a context pack. Costs a JSON key (`sleep` leaves the done result) and slower decay in repositories whose agents never build a context pack, which is the point.
4. **Remember undone archives and never archive them again.** Breaks the loop, but adds state to the ledger, keeps wrong decays for anyone who did not undo, and still runs inside `ari done`.

## Decision

Option 3. It fixes both causes at the place they arise, adds no state, and keeps every guarantee of the memory model: deduplication, the budget (a hard cap that the `pre-compact` hook still enforces when knowledge is over it), the rehearsal of `--apply`, the ledger and undo, and the protection of constraints and decisions are untouched. Decay becomes more conservative, never less: an entry is still archived when enough tasks that read knowledge passed it over.

Concretely:

- `finishStage` stops calling the pass: no `sleep` option, no `sleepAfterDone`, no `sleep` field in `FinishedStage`; `driveTask` stops passing `sleep`. The done document drops `sleep`. The snapshot after an advanced stage and its warning stay as they are.
- `services/sleep-usage.ts` gains `readKnowledge(task)`: true when the record's `knowledgeUsed` is not empty or its `journalStats` counts a `context` event. `decay` filters `doneTasks(tasks)` through it before taking the window. The pass folds this worktree's journals into the records in memory first, as it already does, so a done task whose journal is still here counts with its fresh statistics.
- Docs: the Sleep section of the design, the `ari done` and `ari memory --sleep` sections of the reference, the README's memory paragraph and the package guide's services line say where the pass runs and how decay counts.

## Acceptance criteria

- AC-1: `ari done` that finishes a task writes no knowledge file, no ledger entry and prunes no other journal, even when a pass would archive a duplicate and a decayed entry; its own journal is still folded; its JSON has no `sleep` key; attended `ari run` settles behave the same and still print snapshot warnings; `ari memory --sleep` afterwards archives what the pass would have.
- AC-2: decay counts only done tasks that built a context pack (`journalStats.context` or a non-empty `knowledgeUsed`); fewer counting tasks than the window archive nothing; an old entry that the counting tasks did not use is still archived as `decay`; dedup, budget, rehearsal and the protection of constraints and decisions are unchanged.
- AC-3: a pass rewrites only the files it archives, and a second pass right after archives and prunes nothing, reports `ledger: null` and writes no ledger entry.
- AC-4: design, reference, README and package guide describe where the pass runs, the done result without `sleep` and the decay window of tasks that built a context pack; no page says the pass runs when a task reaches `done`.
- AC-5: the locked suites pass unchanged and the updated suites pass.

## Scope

- `packages/ariadne/src/services/run-loop.ts`, `documents.ts`, `sleep.ts` and `sleep-usage.ts` (the glob `src/services/*.ts` and `src/commands/**` leave room for a renderer, but no command is expected to change).
- Tests: the new `tests/memory/sleep-churn.test.ts` at the CLI boundary, and the suites that pinned the old behaviour: `tests/cli/workflow.test.ts` (a duplicate archived by `done` becomes one archived by `ari memory --sleep`), `tests/hooks/memory-events.test.ts` (the done result names no pass), `tests/cli/run-queue.test.ts`, `tests/cli/run.test.ts`, `tests/memory/sleep.test.ts`, `tests/memory/sleep-ledger-growth.test.ts`, `tests/memory/memory-state-files.test.ts` (decay fixtures that relied on tasks without a context pack record an empty context event), and the key lists of `tests/cli/done-waiting.test.ts`, `tests/cli/mcp-parity.test.ts` and `tests/snapshots/auto.test.ts`; `tests/memory/helpers.ts` only if a fixture helper is needed.
- Docs: `packages/ariadne/docs/design.md`, `docs/reference.md`, `README.md`, `AGENTS.md`.
- Left alone: the hooks' pass (`services/hooks/policy.ts`), the due signal, `--apply`, undo, the ledger, the budget step, the rehearsal, `ari doctor`, and the locked suites.

## Risks and open questions

- A JSON consumer that read `sleep` from `ari done --json` loses it. The MCP parity and done key tests pin the new key set, and the reference says so; nothing in this repository reads the key.
- Repositories that never build a context pack no longer decay at all; the budget still bounds them and archives the least used, oldest entries when they grow past `knowledge.maxBytes`. That is the intended trade: no entry is lost for lack of evidence.
- The pass no longer runs by itself after a task, so consolidation waits for `ari memory --sleep`, the `pre-compact` hook or `knowledge.sleepOnStop`; `ari doctor` and `--if-due` still say when it is due.
- Records written by older ari versions without `journalStats` count only when `knowledgeUsed` is not empty, which is the same evidence they always carried.
