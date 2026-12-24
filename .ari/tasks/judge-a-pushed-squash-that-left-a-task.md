---
title: "Judge a pushed squash that left a task unfinished"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/verify/scope.ts
  - packages/ariadne/src/services/verify/local.ts
  - packages/ariadne/src/services/verify/locks.ts
  - packages/ariadne/tests/cli/verify-squash-unfinished.test.ts
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/AGENTS.md
  - .ari/designs/judge-a-pushed-squash-that-left-a-task.md
lock:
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
    text: "Plain ari verify, run in a second worktree of a pushed branch (deps) that merged origin/main after main took a pushed squash commit of a branch that finished a docs task (scope docs/**, lock src/**) and then started a source task (scope src/**), changed src/app.txt and blocked it, exits 0 when the branch's own commits change nothing else: the finished docs task is ok, its scope and locked gates pass with no details, and its attested entries say '<squash> starts 2 tasks and finishes 1; its paths are checked against the union of their scopes' for the scope gate and '<squash> starts 2 tasks and finishes 1; locked paths that a companion's scope holds are not counted' for the locked gate; the code before this task fails that docs task with 'outside the scope: src/app.txt', because a squash's companions were only the tasks done at the squash. tests/cli/verify-squash-unfinished.test.ts pins it at the CLI boundary."
    checks: [squash-unfinished]
  - id: "AC-2"
    text: "In that run the blocked source task is not in the report's tasks, because plain ari verify leaves out an unfinished task that is not the active task of the worktree and whose record and contract at HEAD are byte-for-byte those of a pushed boundary commit of the window (one that the merge brought in unchanged); the code before this task selects it and fails it with 'outside the scope: deps/versions.txt' and 'outside the scope: docs/done.md', work of the branch and of its squash companion. ari verify --base and --all select tasks exactly as before."
    checks: [squash-unfinished, verify-unchanged]
  - id: "AC-3"
    text: "Verify stays as strict for a task's own work: (a) when the finished docs task of the squash also wrote notes/stray.txt, which no scope of a task that the squash starts holds, plain ari verify exits 1, lists only that task in failed and its scope gate fails with exactly the detail 'outside the scope: notes/stray.txt'; (b) when the branch changes the blocked task's record after the merge (a note) and commits notes/stray.txt, plain ari verify judges that task, lists it in failed with the problem 'outside the scope: notes/stray.txt' and exits 1; (c) when the worktree that holds the blocked task as its active task merges the squash and writes notes/stray.txt, plain ari verify judges that task the same way and exits 1. Each case has a test in tests/cli/verify-squash-unfinished.test.ts."
    checks: [squash-unfinished]
  - id: "AC-4"
    text: "Every other behaviour of verify is unchanged: a squash whose companions are all done keeps the text '<squash> starts and finishes <n> tasks; ...' for both the scope and the locked gate, a companion that the squash did not start (its record held a base in the squash's parent) still does not count, #207's judgement of a done squash task over its own squash commit in local mode stays, and the locked suites pass unchanged: verify.test.ts, verify-finished-window.test.ts, verify-shapes.test.ts, verify-recompute.test.ts, verify-unfinished.test.ts, verify-unpushed.test.ts, verify-pushed-merges.test.ts, verify-coverage.test.ts, verify-push.test.ts, verify-push-findings.test.ts, verify-push-docs.test.ts, verify-forgery.test.ts, verify-deleted.test.ts, verify-merged-ref.test.ts, scope-ari-paths.test.ts and memory/verify.test.ts."
    checks: [verify-local, verify-unchanged]
  - id: "AC-5"
    text: "docs/design.md and docs/reference.md say that a squash commit's companions are every task that it starts, done or not, give the attested text 'starts <n> tasks and finishes <m>' for a squash that left a task unfinished, and say that plain ari verify leaves out an unfinished task, other than the active one, that a merge brought in unchanged from a pushed boundary commit; packages/ariadne/AGENTS.md names local.ts's broughtInUnchanged; a documentation test in tests/cli/verify-squash-unfinished.test.ts asserts these texts, and the locked documentation tests of verify-recompute.test.ts and verify-push-docs.test.ts still pass."
    checks: [squash-unfinished, verify-local, verify-unchanged]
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
The pre-push hook (plain `ari verify`) refuses to push a branch that merged develop after #213 landed as squash 93625fdf. That squash started five tasks and finished four; the fifth, build-release-unit-binaries-in-the-release-workflow, was still blocked. Two gaps in local mode make the push fail although the branch's own commits are fine:

1. `services/verify/scope.ts` `companionScopes` counts only the tasks that are done at the squash, so the blocked task's files (release.yml, ci.yml, tools scripts, guides) fall outside the union of the four done tasks' scopes, and each of those fails with "scope: recorded passed, now failed".
2. The blocked task itself is selected, because the local fork is the merge base of the two pushed boundary commits and every record that the merge brings in counts as changed. Its base is not reachable, so its window runs from the parent of its start commit to the working tree and blames it for the squash companions' work and for the branch's own work.

The fix counts every task that a squash starts as its companion, done or not (the attested text says how many it started and how many it finished when they differ), and makes plain `ari verify` leave out an unfinished task that is not the worktree's active task and whose record and contract at `HEAD` equal those at a pushed boundary commit, since the push does not change it and `--base` would not select it either. #207's judgement of a done squash task over its own commit stays as it is. A task's own out-of-scope work still fails: the tests pin a stray path of the finished task, an unfinished task whose record the branch changed, and the worktree's active task. The CLI-boundary repro is in `tests/cli/verify-squash-unfinished.test.ts`; its first test fails on the code before this task.
