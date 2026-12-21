---
title: "Address review: Keep one active task per worktree and evidence on the judged tree"
pack: "basic"
priority: "high"
scope: ["packages/ariadne/src/services/workflow.ts", "packages/ariadne/src/services/worktrees.ts", "packages/ariadne/src/services/run-loop.ts", "packages/ariadne/docs/design.md", "packages/ariadne/tests/services/active-pointer.test.ts", "packages/ariadne/tests/services/workflow.test.ts", "packages/ariadne/tests/services/worktrees.test.ts", "packages/ariadne/tests/cli/judged-tree.test.ts"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "When 'ari done' has recorded the last stage as done and the pointer cannot be released afterwards (the claim lock times out or the pointer cannot be read or removed), it still reports the outcome done, exits 0, runs the sleep pass and prints a warning that names the task and the cause; the pointer left on a done task leaves the worktree free for the next start"
    checks: [pointer]
  - id: "AC-2"
    text: "A pointer in another worktree holds its task only while that worktree's record of the task reads active or blocked: a pointer that a start left on a task still ready there (it stopped between its two writes) or a pointer on a done task neither refuses 'ari task <id> --start' in this worktree nor hides the task from 'ari next', while a pointer on an active or blocked task, or one whose record cannot be read, still holds it"
    checks: [worktrees]
  - id: "AC-3"
    text: "A start whose record cannot be written and whose previous pointer cannot be put back fails with the tag PointerNotRestored, names both causes, and leaves the task ready"
    checks: [pointer]
  - id: "AC-4"
    text: "'ari done' asks the trust question before it hashes the tree, so a file saved while the question is open is judged by every gate and the stage passes instead of failing with TreeChangedDuringGates; a check that writes only under .ari/knowledge/ while the gates run still lets the stage pass"
    checks: [judged, evidence]
  - id: "AC-5"
    text: "The earlier fixes still hold: the pointer of a task started after 'ari done' recorded its task as done survives, a pointer is written before the record and restored when the record fails, a passing stage whose tree changed records nothing with TreeChangedDuringGates, and starting, adopting, finishing, failing, waiting, concurrent starts, review rechecks, unavailable reviews and the trust refusals behave as before"
    checks: [pointer, evidence, unchanged]
checks:
  pointer:
    run: bun test packages/ariadne/tests/services/active-pointer.test.ts --timeout 60000
    expect: pass
    timeout: 300
  worktrees:
    run: bun test packages/ariadne/tests/services/worktrees.test.ts --timeout 60000
    expect: pass
    timeout: 300
  judged:
    run: bun test packages/ariadne/tests/cli/judged-tree.test.ts --timeout 60000
    expect: pass
    timeout: 300
  evidence:
    run: bun test packages/ariadne/tests/services/workflow.test.ts --timeout 60000
    expect: pass
    timeout: 300
  unchanged:
    run: bun test --parallel packages/ariadne/tests/cli/workflow.test.ts packages/ariadne/tests/cli/concurrency.test.ts packages/ariadne/tests/cli/review-recheck.test.ts packages/ariadne/tests/cli/review-unavailable.test.ts packages/ariadne/tests/cli/done-waiting.test.ts packages/ariadne/tests/cli/review.test.ts packages/ariadne/tests/cli/trust.test.ts packages/ariadne/tests/cli/run-queue.test.ts packages/ariadne/tests/cli/run-integration.test.ts --timeout 120000
    expect: pass
    timeout: 1800
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 3
---
Follow-up to task `keep-one-active-task-in-each-worktree-and`, from the review of its fix round.

- **A failed pointer release made a done task look failed.** `ari done` releases the worktree after it has recorded the task as done and removed its journal. The release now takes the claim lock, which can time out, and reads the pointer, which can be unreadable; either made `ari done` exit 1 for a task that is done, skipped the sleep pass and made the run queue count a failed worker. A pointer left on a done task holds nothing, so the release is best-effort: a failure becomes a warning.
- **A half-written start held its task against other worktrees.** Writing the pointer before the record means a start that stops in between leaves a pointer on a task that is still `ready`. Its own worktree treats that as free, but `claimsElsewhere` counted every pointer, so other worktrees could not start the task and `ari next` hid it. A pointer now holds its task elsewhere only while that worktree's record reads active or blocked, the same rule as for the worktree itself; an unreadable record still holds it.
- **Untested paths.** `PointerNotRestored`, the trust question asked before the first hash, and the `.ari/knowledge/**` exception to the re-hash get regression tests.

A reviewer can run the checks and read the `--start` row and the tree-hash paragraph of `docs/design.md`.
