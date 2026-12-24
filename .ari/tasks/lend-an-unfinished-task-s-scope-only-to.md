---
title: "Lend an unfinished task's scope only to a pushed squash"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/verify/scope.ts
  - packages/ariadne/tests/cli/verify-squash-unfinished.test.ts
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/AGENTS.md
  - .ari/designs/lend-an-unfinished-task-s-scope-only-to.md
lock:
  - packages/ariadne/src/services/verify/local.ts
  - packages/ariadne/src/services/verify/locks.ts
  - packages/ariadne/tests/helpers/verify.ts
  - packages/ariadne/tests/helpers/cli.ts
  - packages/ariadne/tests/helpers/git-repo.ts
  - packages/ariadne/tests/cli/verify.test.ts
  - packages/ariadne/tests/cli/verify-finished-window.test.ts
  - packages/ariadne/tests/cli/verify-shapes.test.ts
  - packages/ariadne/tests/cli/verify-recompute.test.ts
  - packages/ariadne/tests/cli/verify-unfinished.test.ts
  - packages/ariadne/tests/cli/verify-unpushed.test.ts
  - packages/ariadne/tests/cli/verify-pushed-merges.test.ts
  - packages/ariadne/tests/cli/verify-coverage.test.ts
  - packages/ariadne/tests/cli/verify-push.test.ts
  - packages/ariadne/tests/cli/verify-push-findings.test.ts
  - packages/ariadne/tests/cli/verify-push-docs.test.ts
  - packages/ariadne/tests/cli/verify-forgery.test.ts
  - packages/ariadne/tests/cli/verify-deleted.test.ts
  - packages/ariadne/tests/cli/verify-merged-ref.test.ts
  - packages/ariadne/tests/cli/scope-ari-paths.test.ts
  - packages/ariadne/tests/memory/verify.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "On a branch whose one commit (a squash of a work branch) starts and finishes a docs task (scope docs/**, lock src/**) and starts a source task that it leaves active (scope src/** and docs/**), and that changes src/app.txt and adds src/extra.txt, both 'ari verify --base main' and 'ari verify --all' exit 1, list the docs task in failed, fail its scope gate with exactly the details 'outside the scope: src/app.txt' and 'outside the scope: src/extra.txt', and fail its locked gate with exactly the details 'changed src/app.txt' and 'added src/extra.txt', as the code before #229 did; the code at #229's head passes that docs task, because companionScopes lent it the active task's scope in every mode. tests/cli/verify-squash-unfinished.test.ts pins both modes at the CLI boundary."
    checks: [squash-unfinished]
  - id: "AC-2"
    text: "Plain ari verify, with origin holding only main and that one commit unpushed on the branch, fails the docs task the same way (the same scope and locked details, the task in failed, exit 1), because a commit that no pushed boundary commit holds lends only the scopes of the tasks it finishes; tests/cli/verify-squash-unfinished.test.ts pins it."
    checks: [squash-unfinished]
  - id: "AC-3"
    text: "Only a pushed squash in plain ari verify (scope.ts companionScopes asks local.ts isPushedSquash) counts a task that it starts and leaves active or blocked as a companion: the existing tests of tests/cli/verify-squash-unfinished.test.ts still pass, including the finished docs task of a pushed squash that left a source task blocked, which stays ok with the attested texts '<squash> starts 2 tasks and finishes 1; its paths are checked against the union of their scopes' and '<squash> starts 2 tasks and finishes 1; locked paths that a companion's scope holds are not counted'."
    checks: [squash-unfinished]
  - id: "AC-4"
    text: "docs/design.md and docs/reference.md say that a task the commit starts and leaves unfinished counts as a companion only for a squash that a pushed boundary commit holds in plain ari verify, and that --base, --all and an unpushed commit count only the tasks the commit finishes, with the phrase 'only for a pushed squash'; packages/ariadne/AGENTS.md says the same of companionScopes; the documentation test in tests/cli/verify-squash-unfinished.test.ts asserts the phrase in all three files."
    checks: [squash-unfinished, verify-unchanged]
  - id: "AC-5"
    text: "Every other behaviour of verify is unchanged, and the locked suites pass unchanged: verify.test.ts, verify-finished-window.test.ts, verify-shapes.test.ts, verify-recompute.test.ts, verify-unfinished.test.ts, verify-unpushed.test.ts, verify-pushed-merges.test.ts, verify-coverage.test.ts, verify-push.test.ts, verify-push-findings.test.ts, verify-push-docs.test.ts, verify-forgery.test.ts, verify-deleted.test.ts, verify-merged-ref.test.ts, scope-ari-paths.test.ts and memory/verify.test.ts; local.ts and locks.ts do not change."
    checks: [verify-local, verify-unchanged]
checks:
  squash-unfinished:
    run: bun test packages/ariadne/tests/cli/verify-squash-unfinished.test.ts --timeout 30000
    expect: pass
    timeout: 900
  verify-local:
    run: bun test packages/ariadne/tests/cli/verify-finished-window.test.ts packages/ariadne/tests/cli/verify-unpushed.test.ts packages/ariadne/tests/cli/verify-pushed-merges.test.ts packages/ariadne/tests/cli/verify-coverage.test.ts packages/ariadne/tests/cli/verify-push.test.ts packages/ariadne/tests/cli/verify-push-findings.test.ts packages/ariadne/tests/cli/verify-push-docs.test.ts --timeout 30000
    expect: pass
    timeout: 1500
  verify-unchanged:
    run: bun test packages/ariadne/tests/cli/verify.test.ts packages/ariadne/tests/cli/verify-shapes.test.ts packages/ariadne/tests/cli/verify-recompute.test.ts packages/ariadne/tests/cli/verify-unfinished.test.ts packages/ariadne/tests/cli/verify-forgery.test.ts packages/ariadne/tests/cli/verify-deleted.test.ts packages/ariadne/tests/cli/verify-merged-ref.test.ts packages/ariadne/tests/cli/scope-ari-paths.test.ts packages/ariadne/tests/memory/verify.test.ts --timeout 30000
    expect: pass
    timeout: 1500
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
Review of #229 found that `services/verify/scope.ts` `companionScopes` lent the scope of a task that a commit starts and leaves unfinished in every mode, not only to a pushed squash under plain `ari verify`. A finished task's out-of-scope paths, and changes to its locked paths, then passed `--base` and `--all` in CI as soon as any task started in the same commit had a scope that covered them, although #229 said `--base` and `--all` stayed as they were. Before #229 such a companion had to be done, so it passed its own gates; afterwards it only had to be started.

The fix asks `isPushedSquash` (local mode, start and finish in one commit, a pushed boundary commit holds it) before it counts an unfinished companion; every other commit counts only the tasks it finishes, as before #229. The pushed squash that #229 fixed is already judged by CI on its own pull request, so the hook does not need to repeat that check. The regression tests build the reviewer's repro (one commit that finishes a docs task, starts an active source task with a wider scope and changes `src/`) and run it under `--base`, `--all` and an unpushed plain `ari verify`; each fails on #229's head.
