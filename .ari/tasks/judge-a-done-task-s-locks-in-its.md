---
title: "Judge a done task's locks in its own window and keep merged base work out of the local verify"
pack: "autonomous"
priority: "high"
scope:
  - packages/ariadne/src/services/verify/**
  - packages/ariadne/src/services/repo.ts
  - packages/ariadne/src/services/task-changes.ts
  - packages/ariadne/tests/cli/**
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/tests/memory/verify.test.ts
  - packages/ariadne/tests/memory/replay.test.ts
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "In --base, --all and plain (local) ari verify, the locked gate of a done task whose finishing commit git holds compares the locked files at the task's base (or the commit that stands in for it, or its frozen lock hashes) with those at its finishing commit, not at HEAD or the working tree: a branch where a done task locks src/** and a later done task changes a file under src verifies ok in local and --base modes, while a change to a locked file that the finishing commit of the locking task holds still fails it with `changed <path>`"
    checks: [windows, verify]
  - id: "AC-2"
    text: "Plain ari verify on a branch that merged a pushed base branch, whose commits squash-finished tasks and changed other paths, judges a task whose finishing commit a remote-tracking ref holds over the window that --base gives a task its <ref> holds (the squash commit and its companions), so that branch verifies ok in local mode where it failed with `outside the scope` before"
    checks: [windows, verify]
  - id: "AC-3"
    text: "Under --base a locked path that <ref> changed and the branch took by a merge inside the task's window still does not count, a change of the branch inside the window still counts, the existing verify tests pass (those that pinned a change after the finish now make it inside the task's window), and docs/design.md and the verify paragraph of packages/ariadne/AGENTS.md describe the window of a done task's locks and the local window of a pushed finish"
    checks: [verify]
checks:
  windows:
    run: bun test packages/ariadne/tests/cli/verify-finished-window.test.ts --timeout 60000
    expect: pass
    timeout: 900
  verify:
    run: bun test packages/ariadne/tests/cli/verify packages/ariadne/tests/memory/verify.test.ts --timeout 60000
    expect: pass
    timeout: 1800
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 3
---
`ari verify` judged a done task's locked gate against `HEAD` (blobs under `--base` and `--all`, the working tree in local mode), so once a task that locks a glob was done, any later task of the branch that changed a file under that glob failed it, and a done contract cannot be amended, so the branch could never be pushed. A lock promises that the task itself left those files unchanged; later changes are governed by the later tasks' own scope, locks and coverage. The gate now ends at the task's finishing commit.

The pre-push verify of a branch that merged a pushed base branch put the fork at the merge base of the boundary commits, so a task that the base branch squash-finished was judged from that old fork to its squash commit and blamed for the paths of every other base commit between them. A task whose finishing commit a remote-tracking ref already holds is now judged over the window `--base` gives a task that `<ref>` holds.

Verify with the new regression tests in `tests/cli/verify-finished-window.test.ts` (each fails on the old code), the verify test files, and the source CLI against a branch with a done task that locks `packages/ariadne/src/**`.
