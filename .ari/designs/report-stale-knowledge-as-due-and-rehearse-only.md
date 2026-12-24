# Report stale knowledge as due and rehearse only measured tasks

## Problem

The previous task (`keep-the-sleep-pass-out-of-ari-done`) moved the sleep pass out of `ari done` and made decay count only done tasks that built a context pack. It left the due signal as it was, and that signal no longer covers the work the pass does.

`sleepDue` (`services/sleep-due.ts`) has three reasons: a done task still has a journal, the active knowledge is over `knowledge.maxBytes`, or candidates wait. `completeStage` already folds and removes the journal of the task it finishes (`services/workflow.ts`), so after `ari done` the journal reason almost never holds. The `pre-compact` and `stop` hooks call `sleepWhenPending`, which reads the facts with `candidates: false`, so in practice they run the pass only over budget. `ari doctor`'s `sleep` check and the resume list of `ari install` read the same signal. Exact duplicates and decayed entries are therefore never archived on their own, and nothing says they wait. Before the previous task the next `ari done` archived them; now only someone who happens to run a bare `ari memory --sleep` does, while the docs say the hooks run the pass.

Example: with `decayAfterTasks: 2`, three done tasks that each built a context pack and a stale `fact` plus an exact duplicate, neither hook runs a pass and `ari doctor` reports `nothing to consolidate`.

A second, smaller gap: the rehearsal of `ari memory --sleep --apply` (`services/sleep-rehearsal.ts`) still takes `doneTasks(tasks).slice(0, rehearsalTasks)` with no filter, while decay now filters with `builtContextPack`. A task that never built a context pack has an empty `knowledgeUsed`, so it protects nothing but still fills the window. With `rehearsalTasks: 10` and ten recent unmeasured tasks, a proposal that archives an entry the eleventh, measured task used passes without `--force`.

## Context

- `services/sleep.ts`: `runPass` folds this worktree's journals in memory (`consolidateJournals`), then runs `deduplicate`, `decay` and `enforceBudget` over a map of the entries; `readSleepFacts` builds the facts and `sleepWhenPending` runs the pass when they are due. The facts already list the tasks and the knowledge entries, so counting what deduplication and decay would archive needs no extra read except the journals of done tasks, which `hasJournal` already touches.
- `services/sleep-due.ts` is a pure function from facts to the answer; `ari memory --sleep --if-due` prints it (`commands/memory/sleep-render.ts` `renderDue`) and `services/doctor/memory.ts` `describe` maps each reason to text with an exhaustive `switch`, so a new reason must be added there.
- `services/sleep-usage.ts` holds `doneTasks` and `builtContextPack`; `services/sleep-apply.ts` calls `rehearse` and names the rehearsed count in its refusal.
- The budget step stays its own reason (`budget`), so the new reason does not need to count budget archives.
- Knowledge consulted:
- ari-freezes-contracthash-at-ari-task: the contract is frozen at `--start`, so every test this change edits is in the scope from the start, and the docs-phrase pins of `tests/memory/sleep-churn.test.ts` are in scope because the docs change.
- the-command-drift-test-reads-every: backticked `ari ...` spans in the docs must name live commands and declared options, so the doc edits use only existing forms.

## Options

1. **Add a `stale` reason computed by the pass's own functions.** `readSleepFacts` runs `deduplicate` and `decay` on a copy of the entries over the tasks with this worktree's journals folded in memory and reports the count; `sleepDue` adds `stale` when it is above zero. The hooks, `--if-due`, doctor and the install resume pick it up with no change of their own. Costs one in-memory dedup and decay per hook event, which reads no repository file listing, and one additive field in the `--if-due` JSON.
2. **Run the full pass from the hooks every time (no due check).** Simple, but every stop and compaction would take the sleep lock and recompute the candidates, and the due signal of doctor and resume would still be blind.
3. **Archive duplicates and decay inside `ari done` again, without committing them.** Brings back the churn the previous task removed.
4. **Only document that `ari memory --sleep` must be run by hand.** Leaves doctor silent and the hooks' description misleading.

For the rehearsal: (a) filter its window with `builtContextPack`, as decay does; or (b) leave it and document the difference. (a) is strictly more protective, matches the previous task's argument that an unmeasured task is no evidence, and costs one filter.

## Decision

Option 1 and (a). The signal then uses exactly the rules of the pass, so it can never claim work that the pass would not do, or miss work it would; and the rehearsal and decay judge by the same evidence.

Concretely:

- `SleepFacts` and `SleepDue` gain `stale: number`; `SleepDueReason` gains `"stale"`, ordered after `budget` and before `candidates`.
- `readSleepFacts` computes `stale` as `deduplicate(copy).length + decay(copy, folded, config).length`, where `copy` is a fresh map of the entries and `folded` is `consolidateJournals(state, tasks).tasks`. Both are computed also with `candidates: false`.
- `doctor/memory.ts` describes `stale` as `<n> entries wait to be archived as exact duplicates or by decay` (`1 entry waits ...` for one); `renderDue` says `no stale entries` when nothing is due.
- `sleep-rehearsal.ts` exports `rehearsalWindow(tasks, window)` = `doneTasks(tasks).filter(builtContextPack).slice(0, window)`; `rehearse` iterates it and `sleep-apply.ts` names its length in the refusal. The message text stays the same.
- Docs: the Sleep section of the design (when the hooks run the pass, the due reasons, the rehearsal window), the reference (`ari memory --sleep`, `--if-due`, its JSON with `stale` and the reasons order, `sleepOnStop`, the `stop` and `pre-compact` hook rows, `--apply`), the README's memory paragraph and the package guide's services line.

## Acceptance criteria

- AC-1: sleep is due with reason `stale` when the pass would archive an exact duplicate or a decayed entry, with no journal and under budget; `readSleepFacts` counts them with the pass's own functions over folded records, also without candidates, matching `--dry-run`; `--if-due` JSON carries `stale` and the reasons order; the not-due text mentions stale entries.
- AC-2: doctor warns with the stale text and hint `ari memory --sleep`, `--if-due` runs the pass, the `pre-compact` hook and the `stop` hook with `sleepOnStop` archive the entries, a second hook writes no ledger entry, and unmeasured tasks keep all of them quiet.
- AC-3: the `--apply` rehearsal window counts only done tasks that built a context pack, and the refusal names that count; `--force`, `rehearsalTasks: 0` and the other checks are unchanged.
- AC-4: design, reference, README and package guide say the hooks run the pass for stale entries, the reference documents `stale` in `--if-due`, and design and reference say the rehearsal counts only done tasks that built a context pack.
- AC-5: the locked suites pass unchanged and the updated suites pass.

## Scope

- Source: `services/sleep.ts`, `services/sleep-due.ts`, `services/sleep-rehearsal.ts`, `services/sleep-apply.ts`, `services/doctor/memory.ts`, `commands/memory/sleep-render.ts`.
- Tests: the new `tests/memory/sleep-stale-due.test.ts`; `tests/memory/sleep-due.test.ts` (facts and due shape gain `stale`, the not-due text); `tests/memory/sleep-rehearsal.test.ts` (the window case uses a task that built a context pack, plus a case that unmeasured tasks do not fill the window); `tests/memory/memory-state-files.test.ts` (the "pre-compact runs it only when it is due" case set up so that no stale entry waits); `tests/memory/sleep-churn.test.ts` (its docs-phrase pins follow the new wording); `tests/memory/helpers.ts` (`doneReadingTask` takes a clock).
- Docs: `packages/ariadne/docs/design.md`, `docs/reference.md`, `README.md`, `AGENTS.md`.
- Left alone: the pass itself (`runPass`, deduplication, decay, budget), `ari done`, the hooks' code (`services/hooks/policy.ts`), the install resume code, the ledger and undo; the locked suites.

## Risks and open questions

- The hooks may now run the pass more often and archive entries mid-session; that is the documented behaviour of the hooks and what `ari done` did before the previous task, and decay now needs measured evidence. On this repository the signal reports `stale: 0`.
- Each `pre-compact` and allowed `stop` event now reads the journals of done tasks and runs dedup and decay in memory; both are linear or quadratic in the number of active entries, which the byte budget bounds, and read no file listing.
- `reasons` gains a value; a consumer that switched exhaustively over the three old values sees a fourth. The field is additive and documented.
- The `ari done --json` result lost its `sleep` key in the previous task; that is a breaking change of a documented JSON contract, so the squash commit of the pull request is marked breaking for the release notes. No code in this task changes it.
