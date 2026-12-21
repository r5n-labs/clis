---
title: "Keep one active task in each worktree and evidence on the judged tree"
pack: "autonomous"
priority: "high"
scope:
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/src/services/store.ts
  - packages/ariadne/docs/design.md
  - packages/ariadne/tests/services/active-pointer.test.ts
  - packages/ariadne/tests/services/workflow.test.ts
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "When 'ari task <b> --start' runs after 'ari done' recorded task a as done but before it cleared the pointer, the pointer still names b afterwards and b is the worktree's active task, so starting a third task is refused; 'ari done' removes the pointer only while it names the finished task, and only under the claim lock"
    checks: [pointer]
  - id: "AC-2"
    text: "'ari task <id> --start' writes the pointer before the record under the claim lock: a pointer write that fails leaves the task ready and no task active without a pointer, a record write that fails puts the previous pointer back (or none), and a pointer that names a ready task leaves the worktree free for another start"
    checks: [pointer]
  - id: "AC-3"
    text: "'ari done' hashes the working tree again after gates that passed; when a gate changed it (a check rewrites a file in scope), it fails with the tag TreeChangedDuringGates and 'the working tree changed while the gates ran', records no evidence, failure, attempt or journal event, and does not advance; a change only under .ari/knowledge/ is accepted, and a failed, waiting, escalated or unavailable outcome is recorded or reported as before"
    checks: [evidence]
  - id: "AC-4"
    text: "Starting, adopting, finishing, failing, waiting and blocking tasks, concurrent starts, review rechecks, unavailable reviews, knowledge written during a review and the trust refusals behave as before"
    checks: [evidence, unchanged]
checks:
  pointer:
    run: bun test packages/ariadne/tests/services/active-pointer.test.ts --timeout 60000
    expect: pass
    timeout: 300
  evidence:
    run: bun test packages/ariadne/tests/services/workflow.test.ts --timeout 60000
    expect: pass
    timeout: 300
  unchanged:
    run: bun test --parallel packages/ariadne/tests/cli/workflow.test.ts packages/ariadne/tests/cli/concurrency.test.ts packages/ariadne/tests/cli/review-recheck.test.ts packages/ariadne/tests/cli/review-unavailable.test.ts packages/ariadne/tests/cli/done-waiting.test.ts packages/ariadne/tests/services/worktrees.test.ts packages/ariadne/tests/cli/review.test.ts packages/ariadne/tests/cli/trust.test.ts --timeout 120000
    expect: pass
    timeout: 1500
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 3
---
TLA+ model checking of one worktree's active pointer (`<git-path>/ari/active.json`) and its task records found three defects in `services/workflow.ts`, two of which reproduce against the code.

- **`ari done` deletes the pointer of a task just started.** `completeStage` records the last stage as done under the record lock and only then calls `clearActive`, which removes the pointer whatever it names. A `ari task b --start` that runs in between sees the pointer name a done task, treats the worktree as free, records b active and writes the pointer for b, which `ari done` then deletes. b is active with no pointer, so a third start is allowed: two active tasks in one worktree, which the design says never happens.
- **A start that stops between its two writes leaves an orphan.** `startTask` writes the record active and then the pointer; a crash between them leaves an active task that no pointer names, and the next start passes the free-worktree check.
- **Evidence can name a tree that no gate judged.** `completeStage` hashes the tree before the gates and records that hash; a gate that rewrites a file makes the evidence (read by the stop hook, by the reuse of a stored review verdict and by `ari run --all`'s integration) name a tree on which the gates never ran.

The fix clears the pointer by compare-and-delete under the claim lock, writes the pointer before the record (a pointer to a ready task leaves the worktree free) with a rollback when the record write fails, and hashes the tree again after gates that passed, refusing to record anything when it changed. A reviewer can run the three checks and read `docs/design.md` (the `--start` row, the `ari done` paragraph and the tree-hash paragraph).
