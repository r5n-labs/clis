---
title: "Leave tasks that the base branch already holds out of the pre-push verify"
pack: "basic"
scope:
  - packages/ariadne/src/services/verify/local.ts
  - packages/ariadne/tests/cli/verify*.test.ts
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/AGENTS.md
lock:
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/tests/cli/verify-pushed-merges.test.ts
  - packages/ariadne/tests/cli/verify-forgery.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "Plain ari verify, in a pushed branch that merged origin/main after main took a pushed squash that started and finished a task and also changed a path outside that task's scope, leaves the task out and exits 0; the code before this task fails it with 'outside the scope: <path>'"
    checks: [merged]
  - id: "AC-2"
    text: "The hook still judges a task that the branch changed after the merge, a task of the branch's own commits, a task that a merge reopened and the active task, and ari verify --base and --all judge every task as before"
    checks: [merged, verify]
  - id: "AC-3"
    text: "docs/design.md, docs/reference.md and AGENTS.md state the new rule and no longer say that a task which one squash started and finished stays selected"
    checks: [merged, docs]
checks:
  merged:
    run: bun test packages/ariadne/tests/cli/verify-squash-merged-finish.test.ts --timeout 120000
    expect: pass
    timeout: 900
  verify:
    run: bun test --parallel=4 --timeout 120000 packages/ariadne/tests/cli/verify-*.test.ts packages/ariadne/tests/cli/decisions-verify.test.ts
    expect: pass
    timeout: 1800
  docs:
    run: "! grep -rnE 'finishedLater|started and finished stays selected' packages/ariadne/src packages/ariadne/docs packages/ariadne/AGENTS.md"
    expect: pass
    timeout: 60
invariants:
  - bun check
  - bun biome check packages/ariadne
budget:
  attempts: 4
---
Squash e3a48a91 (#238) on develop started and finished six tasks and changed `tools/builder/package-budgets.test.ts`, which no task covered. Its own pull request passed `ari verify --base`, but since then every branch that merges develop fails the pre-push hook with "outside the scope", and nothing on that branch can fix it.

The hook answers one question: may these unpushed commits leave this clone. A done task that the merged side already holds, byte for byte, is not changed by them, and the pull request that finished it is where CI judged it. Leave it out of plain `ari verify` whether its start and finish are one commit or several.
