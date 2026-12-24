---
title: "Keep the pre-push hook off the tasks that a merged base branch finished"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/verify/local.ts
  - packages/ariadne/src/services/verify/scope.ts
  - packages/ariadne/tests/cli/verify-squash-merged-finish.test.ts
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/AGENTS.md
  - .ari/designs/keep-the-pre-push-hook-off-the-tasks.md
lock:
  - packages/ariadne/tests/helpers/verify.ts
  - packages/ariadne/tests/helpers/cli.ts
  - packages/ariadne/tests/helpers/git-repo.ts
  - packages/ariadne/tests/cli/verify-squash-unfinished.test.ts
  - packages/ariadne/tests/cli/verify-finished-window.test.ts
  - packages/ariadne/tests/cli/verify-pushed-merges.test.ts
  - packages/ariadne/tests/cli/verify-unpushed.test.ts
  - packages/ariadne/tests/cli/verify-shapes.test.ts
  - packages/ariadne/tests/cli/verify-recompute.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "Plain ari verify, in a pushed branch that merged origin/main after main took a pushed squash S1 that started a source task and left it blocked, a pushed commit that changed build/** outside every task, and a pushed squash S2 that finished the source task and also started and finished a docs task, exits 0 when the branch's own commits change nothing else: the source task is not failed for build/** and the docs task is not failed for the source task's paths in S2; the code before this task fails both with 'outside the scope: <path>'. tests/cli/verify-squash-merged-finish.test.ts pins it at the CLI boundary."
    checks: [merged-finish]
  - id: "AC-2"
    text: "ari verify --base and --all judge those tasks exactly as before, and the locked suites pass unchanged."
    checks: [merged-finish, verify-locked]
checks:
  merged-finish:
    run: bun test packages/ariadne/tests/cli/verify-squash-merged-finish.test.ts --timeout 30000
    expect: pass
    timeout: 900
  verify-locked:
    run: bun test packages/ariadne/tests/cli/verify-squash-unfinished.test.ts packages/ariadne/tests/cli/verify-finished-window.test.ts packages/ariadne/tests/cli/verify-pushed-merges.test.ts packages/ariadne/tests/cli/verify-unpushed.test.ts packages/ariadne/tests/cli/verify-shapes.test.ts packages/ariadne/tests/cli/verify-recompute.test.ts --timeout 30000
    expect: pass
    timeout: 1500
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
After develop took #226 as squash dee2f544, plain `ari verify` (the pre-push hook) fails every branch that merges develop, in the installed ari 0.13.0 and in the source of #229 alike. Two done tasks that develop alone finished fail their scope gate:

1. build-release-unit-binaries-in-the-release-workflow was started in squash 93625fdf, before the local fork, and finished in dee2f544. Its window runs from its base to dee2f544 and so takes in #224's base-branch work (`AGENTS.md`, `package.json`, `tools/builder/**`). #207's `isPushedSquash` covers only a task whose start and finish are one commit.
2. recover-an-interrupted-placeholder-and-keep-release-binaries was started and finished in dee2f544, which also finished build-release-unit-binaries. That task did not start in dee2f544, so `companionScopes` does not count it, and its paths (`tools/scripts/release-units*.ts`) fall outside the union.

`ari verify --base origin/develop` selects neither task, so CI is not affected. The fix is blocked on a person's decision; see the task's question.
