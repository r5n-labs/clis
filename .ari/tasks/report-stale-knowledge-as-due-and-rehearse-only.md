---
title: "Report stale knowledge as due and rehearse only measured tasks"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/sleep.ts
  - packages/ariadne/src/services/sleep-due.ts
  - packages/ariadne/src/services/sleep-rehearsal.ts
  - packages/ariadne/src/services/sleep-apply.ts
  - packages/ariadne/src/services/doctor/memory.ts
  - packages/ariadne/src/commands/memory/sleep-render.ts
  - packages/ariadne/tests/memory/sleep-stale-due.test.ts
  - packages/ariadne/tests/memory/sleep-due.test.ts
  - packages/ariadne/tests/memory/sleep-rehearsal.test.ts
  - packages/ariadne/tests/memory/sleep-churn.test.ts
  - packages/ariadne/tests/memory/memory-state-files.test.ts
  - packages/ariadne/tests/memory/helpers.ts
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - .ari/designs/report-stale-knowledge-as-due-and-rehearse-only.md
lock:
  - packages/ariadne/tests/hooks/sleep-on-stop.test.ts
  - packages/ariadne/tests/hooks/memory-events.test.ts
  - packages/ariadne/tests/memory/sleep.test.ts
  - packages/ariadne/tests/memory/sleep-dedup.test.ts
  - packages/ariadne/tests/memory/sleep-undo.test.ts
  - packages/ariadne/tests/memory/sleep-dry-run.test.ts
  - packages/ariadne/tests/memory/knowledge-budget.test.ts
  - packages/ariadne/tests/cli/doctor.test.ts
  - packages/ariadne/tests/cli/command-drift.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "Sleep is due with the reason `stale` when the deterministic pass would archive an entry as an exact duplicate or by decay, although no done task has a journal and the active knowledge fits its budget. `readSleepFacts` counts those entries as `stale` with the pass's own deduplication and decay over the records with this worktree's journals folded in memory, also with `candidates: false`, and the count equals what `ari memory --sleep --dry-run` would archive for those reasons. The `--if-due` JSON carries `stale` and lists the reasons in the order `journals`, `budget`, `stale`, `candidates`; the text that nothing is due also says that no stale entries wait"
    checks: [stale, due]
  - id: "AC-2"
    text: "The surfaces that read the due signal act on it: `ari doctor`'s `sleep` check warns `sleep is due: <n> entries wait to be archived as exact duplicates or by decay` with the hint `ari memory --sleep`, `ari memory --sleep --if-due` runs the pass, the `pre-compact` hook and the `stop` hook with `knowledge.sleepOnStop` run it and archive those entries, and a second hook right after writes no ledger entry. Done tasks that never built a context pack still make nothing decay, so they leave the signal, doctor and the hooks quiet"
    checks: [stale, due]
  - id: "AC-3"
    text: "The rehearsal of `ari memory --sleep --apply` looks back the last `knowledge.rehearsalTasks` done tasks that built a context pack, the same tasks that decay counts, so done tasks that never built one cannot push a recent use out of the window; the refusal names the number of tasks it rehearsed against. `--force`, `rehearsalTasks: 0` and every other check of `--apply` are unchanged"
    checks: [rehearsal]
  - id: "AC-4"
    text: "The design, the reference, the README and the package guide say that the `pre-compact` and `stop` hooks also run the pass when an entry waits to be archived as an exact duplicate or by decay, the reference documents `stale` in the `--if-due` JSON, and the design and the reference say that the rehearsal counts only done tasks that built a context pack"
    checks: [stale, churn]
  - id: "AC-5"
    text: "Everything else behaves as before: the locked suites pass unchanged, and the updated suites that cover the pass, the hooks' pass and the docs pass"
    checks: [churn, due, rehearsal, unchanged]
checks:
  stale:
    run: bun test packages/ariadne/tests/memory/sleep-stale-due.test.ts --timeout 60000
    expect: pass
    timeout: 600
  due:
    run: bun test packages/ariadne/tests/memory/sleep-due.test.ts packages/ariadne/tests/memory/memory-state-files.test.ts --timeout 60000
    expect: pass
    timeout: 600
  rehearsal:
    run: bun test packages/ariadne/tests/memory/sleep-rehearsal.test.ts --timeout 60000
    expect: pass
    timeout: 600
  churn:
    run: bun test packages/ariadne/tests/memory/sleep-churn.test.ts --timeout 60000
    expect: pass
    timeout: 600
  unchanged:
    run: bun test packages/ariadne/tests/hooks/sleep-on-stop.test.ts packages/ariadne/tests/hooks/memory-events.test.ts packages/ariadne/tests/memory/sleep.test.ts packages/ariadne/tests/memory/sleep-dedup.test.ts packages/ariadne/tests/memory/sleep-undo.test.ts packages/ariadne/tests/memory/sleep-dry-run.test.ts packages/ariadne/tests/memory/knowledge-budget.test.ts packages/ariadne/tests/cli/doctor.test.ts packages/ariadne/tests/cli/command-drift.test.ts --timeout 60000
    expect: pass
    timeout: 1800
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
The previous task took the sleep pass out of `ari done`, but left the due signal as it was. `sleepDue` knows three reasons (journals of done tasks, the byte budget, candidates), and `ari done` already folds and removes the journal of the task it finishes, so after it the journal reason almost never holds. The `pre-compact` and `stop` hooks read the facts without candidates, so they now run the pass only when the knowledge is over budget, and `ari doctor` and the resume list of `ari install` say nothing is due while an exact duplicate or a decayed entry waits. Before the previous task the next `ari done` archived them; now only a bare `ari memory --sleep` does.

This task adds the reason `stale`: the number of entries that the pass's own deduplication and decay would archive, computed by the same functions over the same records, so the signal and the pass cannot disagree. The hooks, `--if-due`, doctor and the install resume then act on it. It also makes the rehearsal of `--apply` count only done tasks that built a context pack, the same evidence that decay now counts, because an unmeasured task credits no entry and would only push the tasks that did use one out of the window.

A reviewer verifies it with `tests/memory/sleep-stale-due.test.ts`, which drives the facts, `ari doctor`, `--if-due` and both hooks on a repository where a duplicate and a decayed entry wait with no journal and under the budget, and checks that unmeasured tasks keep everything quiet; with the new rehearsal case in `tests/memory/sleep-rehearsal.test.ts`; with the updated due, hook-pass and docs suites; and with the locked suites, which pass unchanged.
