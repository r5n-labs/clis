---
title: "Keep the sleep pass out of ari done and decay only on measured use"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/*.ts
  - packages/ariadne/src/commands/**
  - packages/ariadne/tests/memory/sleep-churn.test.ts
  - packages/ariadne/tests/memory/sleep.test.ts
  - packages/ariadne/tests/memory/memory-state-files.test.ts
  - packages/ariadne/tests/memory/sleep-ledger-growth.test.ts
  - packages/ariadne/tests/memory/helpers.ts
  - packages/ariadne/tests/cli/workflow.test.ts
  - packages/ariadne/tests/cli/run.test.ts
  - packages/ariadne/tests/cli/run-queue.test.ts
  - packages/ariadne/tests/cli/done-waiting.test.ts
  - packages/ariadne/tests/cli/mcp-parity.test.ts
  - packages/ariadne/tests/hooks/memory-events.test.ts
  - packages/ariadne/tests/snapshots/auto.test.ts
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - .ari/designs/keep-the-sleep-pass-out-of-ari-done.md
lock:
  - packages/ariadne/tests/hooks/sleep-on-stop.test.ts
  - packages/ariadne/tests/memory/sleep-undo.test.ts
  - packages/ariadne/tests/memory/sleep-rehearsal.test.ts
  - packages/ariadne/tests/memory/sleep-due.test.ts
  - packages/ariadne/tests/memory/sleep-dry-run.test.ts
  - packages/ariadne/tests/memory/sleep-dedup.test.ts
  - packages/ariadne/tests/memory/knowledge-budget.test.ts
  - packages/ariadne/tests/cli/run-resume-docs.test.ts
  - packages/ariadne/tests/cli/command-drift.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "`ari done` that finishes a task runs no sleep pass: it writes no file under `.ari/knowledge/`, writes no sleep ledger entry under `<git-path>/ari/sleep/` and prunes no other task's journal, also when a pass would archive a duplicate or a decayed entry; its own task's journal is still folded into its record as before, and its JSON result no longer has a `sleep` key. The same holds for the stages that an attended `ari run` settles, which still print their snapshot warnings. `ari memory --sleep` run afterwards archives exactly what the pass would have archived"
    checks: [churn, updated]
  - id: "AC-2"
    text: "Decay judges an entry only by done tasks that read knowledge: a done task counts towards the window of the last `knowledge.decayAfterTasks` done tasks only when it built a context pack (its record's `journalStats` counts a `context` event, after the pass folds the journals of this worktree, or its `knowledgeUsed` is not empty). A done task that never built a context pack is no evidence that an entry went unused, so with fewer counting tasks than the window decay archives nothing, and an entry older than the window that none of the counting tasks used is still archived with reason `decay`. Deduplication, the budget, the rehearsal and the protection of `constraint` and `decision` entries are unchanged"
    checks: [churn, updated]
  - id: "AC-3"
    text: "A pass changes only the entries it archives: every other file under `.ari/knowledge/` keeps its bytes, and a second `ari memory --sleep` right after the first archives nothing, prunes nothing, reports `ledger: null` and writes no ledger entry"
    checks: [churn]
  - id: "AC-4"
    text: "The design, the reference, the README and the package guide say that the pass runs from `ari memory --sleep`, the `pre-compact` hook when it has work of its own and the `stop` hook with `knowledge.sleepOnStop`, never inside `ari done` or a settle of `ari run`, that the `done` result has no `sleep` key, and that decay counts only done tasks that built a context pack; no page still says that the pass runs when a task reaches `done`"
    checks: [churn]
  - id: "AC-5"
    text: "Everything else behaves as before: the locked suites pass unchanged, and the updated suites that cover `ari done`, `ari run`, the hooks and the sleep pass pass"
    checks: [updated, unchanged]
checks:
  churn:
    run: bun test packages/ariadne/tests/memory/sleep-churn.test.ts --timeout 60000
    expect: pass
    timeout: 600
  updated:
    run: bun test packages/ariadne/tests/memory/sleep.test.ts packages/ariadne/tests/memory/memory-state-files.test.ts packages/ariadne/tests/memory/sleep-ledger-growth.test.ts packages/ariadne/tests/cli/workflow.test.ts packages/ariadne/tests/cli/run.test.ts packages/ariadne/tests/cli/run-queue.test.ts packages/ariadne/tests/cli/done-waiting.test.ts packages/ariadne/tests/cli/mcp-parity.test.ts packages/ariadne/tests/hooks/memory-events.test.ts packages/ariadne/tests/snapshots/auto.test.ts --timeout 60000
    expect: pass
    timeout: 1800
  unchanged:
    run: bun test packages/ariadne/tests/hooks/sleep-on-stop.test.ts packages/ariadne/tests/memory/sleep-undo.test.ts packages/ariadne/tests/memory/sleep-rehearsal.test.ts packages/ariadne/tests/memory/sleep-due.test.ts packages/ariadne/tests/memory/sleep-dry-run.test.ts packages/ariadne/tests/memory/sleep-dedup.test.ts packages/ariadne/tests/memory/knowledge-budget.test.ts packages/ariadne/tests/cli/run-resume-docs.test.ts packages/ariadne/tests/cli/command-drift.test.ts --timeout 60000
    expect: pass
    timeout: 1200
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
After almost every `ari done`, the automatic sleep pass rewrites about twenty committed `.ari/knowledge/` files that the agent never wrote, so every agent runs `ari memory --sleep --undo` before it commits, and the next `ari done` archives the same entries again. The pass runs inside `ari done` (`finishStage` in `services/run-loop.ts`, also for the settles of an attended `ari run`), and what it changes is no reformat: each file flips `status: "active"` to `"archived"` with reason `decay`. Decay archives an entry that none of the last `knowledge.decayAfterTasks` done tasks used, but a task credits uses only through the context events of `ari context`, the session start or a run prompt; in this repository 78 of 98 done tasks never built a context pack, so their empty `knowledgeUsed` reads as "unused" and decay retires entries nobody had a chance to use.

This task takes the pass out of `ari done` and the run's settles, so recording a task changes only that task's files, and makes decay count only done tasks that built a context pack. The pass still runs from `ari memory --sleep`, the `pre-compact` hook when it has work of its own and the `stop` hook with `knowledge.sleepOnStop`; deduplication, the budget, the rehearsal, the ledger, undo and the protection of constraints and decisions stay as they are.

A reviewer verifies it with `tests/memory/sleep-churn.test.ts`, which drives the CLI: `ari done` on a repository where a pass would archive a duplicate and a decayed entry leaves every knowledge file and the ledger alone, `ari memory --sleep` then archives them, tasks without a context pack never make an entry decay, a second pass changes nothing, and the docs say so; with the updated suites, and with the locked suites, which pass unchanged.
