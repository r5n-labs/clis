---
title: "Check paths under .ari and every commit against task scopes"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/store.ts
  - packages/ariadne/src/services/ari-paths.ts
  - packages/ariadne/src/services/gates.ts
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/src/services/hooks/scope.ts
  - packages/ariadne/src/services/verify/**
  - packages/ariadne/src/services/verify.ts
  - packages/ariadne/src/services/task-changes.ts
  - packages/ariadne/src/services/task-history.ts
  - packages/ariadne/src/services/repo.ts
  - packages/ariadne/src/services/run-queue/integrate.ts
  - packages/ariadne/src/commands/gates.ts
  - packages/ariadne/src/commands/memory/verify.ts
  - packages/ariadne/tests/cli/scope-ari-paths.test.ts
  - packages/ariadne/tests/cli/verify-coverage.test.ts
  - packages/ariadne/tests/cli/memory.test.ts
  - packages/ariadne/tests/services/store.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
  - .ari/designs/check-paths-under-ari-and-every-commit-against.md
lock:
  - packages/ariadne/tests/cli/verify.test.ts
  - packages/ariadne/tests/memory/verify.test.ts
  - packages/ariadne/tests/cli/verify-forgery.test.ts
  - packages/ariadne/tests/cli/verify-deleted.test.ts
  - packages/ariadne/tests/cli/verify-unfinished.test.ts
  - packages/ariadne/tests/cli/verify-unpushed.test.ts
  - packages/ariadne/tests/cli/verify-shapes.test.ts
  - packages/ariadne/tests/cli/verify-people.test.ts
  - packages/ariadne/tests/cli/verify-recompute.test.ts
  - packages/ariadne/tests/cli/verify-regression.test.ts
  - packages/ariadne/tests/cli/run-integration.test.ts
  - packages/ariadne/tests/cli/workers-integration.test.ts
  - packages/ariadne/tests/cli/run-commit.test.ts
  - packages/ariadne/tests/services/workflow.test.ts
depends:
  - make-verify-trust-git-history-over-the-task
  - recompute-every-gate-that-verify-can-and-list
criteria:
  - id: "AC-1"
    text: "Only ari's state paths (.ari/tasks/<id>.json and .ari/tasks/<id>.md for a valid task id, .ari/designs/**/*.md, the artifact files that the task's pack declares under .ari/designs, and .ari/knowledge/*.md) and its configuration paths (.ari/config.json, .ari/packs/*.yaml and .ari/allowed_signers) are exempt from task scopes; every other path under .ari is checked like any file by the scope gate of ari done and ari check, by ari scope with and without --staged, by the finishing-commit rule of the pre-commit hook and by the scope gate of ari verify, so a task with scope src/** that writes .ari/sneaky.test.ts or .ari/designs/sneaky.test.ts fails ari scope and ari done, which list the path as outside the scope, and ari verify --base with 'outside the scope: <path>'"
    checks: [scope-ari-paths]
  - id: "AC-2"
    text: "ari task <id> --start refuses a dirty path under .ari that is neither a state nor a configuration path with 'Task \"<id>\" cannot start with uncommitted files under .ari that are neither ari's state nor its configuration: <paths>' before it changes anything, and keeps today's message and order for dirty paths outside .ari"
    checks: [scope-ari-paths, scope-callers]
  - id: "AC-3"
    text: "The verify report gains configChanges, a list of { path, details } for the configuration paths that the range changed (fork..HEAD in --base and in the unpushed range of local mode; empty elsewhere), sorted by path with empty details in this task, and the text output prints 'configuration changed: <path>' for each, without failing the run; a task that writes .ari/packs/weak.yaml passes its scope gate and appears there"
    checks: [scope-ari-paths, verify-coverage]
  - id: "AC-4"
    text: "When requireTask is true in the configuration at <ref> (not HEAD's), ari verify --base <ref> lists in uncovered every { commit, path } of a non-merge commit of fork..HEAD (against its first parent) and of the remerge diff of a merge commit (git show --remerge-diff) whose path is neither a state nor a configuration path and is not in the authoritative scope of a task whose window holds that commit (done tasks whose finishing commit lies in the range, and tasks active or blocked at HEAD from their base to HEAD); any entry makes it exit 1 and prints 'uncovered <short commit> <path>: no task's scope and window covers it (requireTask is true at <ref>)'; plain ari verify applies the same rule to its unpushed range with requireTask read at the fork commit of that range; while it applies, a merge commit with more than two parents fails the run with VerifyOctopusMerge, and a merge commit in the range on git older than 2.36 with VerifyGitTooOld, because git shows no remerge diff for them"
    checks: [verify-coverage]
  - id: "AC-5"
    text: "A change committed with git commit --no-verify after a task's finishing commit fails ari verify --base <ref> and the unpushed range of plain ari verify when <ref> requires a task, while the commits of a finished task, a squash merge of one or several tasks, a rebase, a merge of <ref> into the branch, an active task's commits and commits that change only ari state or configuration pass; with requireTask false at <ref>, or true only in HEAD's configuration, uncovered stays empty"
    checks: [verify-coverage]
  - id: "AC-6"
    text: "With requireTask true and no active task, ari scope --staged accepts a commit whose staged paths are all state or configuration paths, as verify's coverage does, and still refuses any other commit without a task and a finishing commit that stages a file outside the finished task's scope"
    checks: [scope-ari-paths, queue-unchanged]
  - id: "AC-7"
    text: "The verify report's top-level keys become configChanges, failed, mode, ref, tasks and uncovered in every mode; the run queue treats an uncovered entry like a failing task when it verifies a combined tree"
    checks: [verify-coverage, memory-keys, queue-unchanged]
  - id: "AC-8"
    text: "The existing scope, start, verify and run queue expectations still hold"
    checks: [verify-unchanged, verify-history, queue-unchanged, scope-callers]
  - id: "AC-9"
    text: "docs/reference.md and docs/design.md describe which .ari paths are exempt from scopes, the start rule for other .ari paths, configChanges, uncovered and the requireTask rule of --base and of the unpushed range, and recommend a CODEOWNERS entry for .ari/config.json, .ari/packs/ and .ari/allowed_signers; the README says that ari verify --base needs git 2.36 or later; the command drift test passes"
    checks: [verify-coverage, drift]
checks:
  scope-ari-paths:
    run: bun test packages/ariadne/tests/cli/scope-ari-paths.test.ts packages/ariadne/tests/services/store.test.ts --timeout 30000
    expect: pass
    timeout: 300
  verify-coverage:
    run: bun test packages/ariadne/tests/cli/verify-coverage.test.ts --timeout 30000
    expect: pass
    timeout: 600
  memory-keys:
    run: bun test packages/ariadne/tests/cli/memory.test.ts --timeout 30000
    expect: pass
    timeout: 300
  verify-unchanged:
    run: bun test packages/ariadne/tests/cli/verify.test.ts packages/ariadne/tests/memory/verify.test.ts --timeout 30000
    expect: pass
    timeout: 600
  verify-history:
    run: bun test packages/ariadne/tests/cli/verify-forgery.test.ts packages/ariadne/tests/cli/verify-deleted.test.ts packages/ariadne/tests/cli/verify-unfinished.test.ts packages/ariadne/tests/cli/verify-unpushed.test.ts packages/ariadne/tests/cli/verify-shapes.test.ts packages/ariadne/tests/cli/verify-people.test.ts packages/ariadne/tests/cli/verify-recompute.test.ts packages/ariadne/tests/cli/verify-regression.test.ts --timeout 30000
    expect: pass
    timeout: 900
  queue-unchanged:
    run: bun test packages/ariadne/tests/cli/run-integration.test.ts packages/ariadne/tests/cli/workers-integration.test.ts packages/ariadne/tests/cli/run-commit.test.ts --timeout 30000
    expect: pass
    timeout: 600
  scope-callers:
    run: bun test packages/ariadne/tests/cli/workflow.test.ts packages/ariadne/tests/services/workflow.test.ts packages/ariadne/tests/cli/hooks.test.ts packages/ariadne/tests/hooks/projects.test.ts packages/ariadne/tests/hooks/shell.test.ts packages/ariadne/tests/cli/design.test.ts --timeout 30000
    expect: pass
    timeout: 900
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
Two holes remain after verify trusts git history. First, every path under .ari is exempt from task scopes, so an agent can write a test file or a pack there, even inside .ari/designs, and pass the scope gate. Second, verify only looks at commits that belong to a task, so a change committed with --no-verify after a task finished passes CI even when the repository requires a task for every change. This task narrows the exemption to ari's own state and configuration (refusing a stray .ari file already at the start), lists configuration changes in the verify report, and, when <ref> requires a task, makes ari verify --base and the pre-push range check that every changed path of every commit lies in the scope and window of a task, while the pre-commit hook accepts the state-only and configuration-only commits that verify accepts.

Verify with requireTask true at <ref>: finish a task, then commit a docs change with --no-verify; ari verify --base <ref> exits 1 and names that commit and path. Then write .ari/designs/sneaky.test.ts in a task with scope src/**: ari scope fails.
