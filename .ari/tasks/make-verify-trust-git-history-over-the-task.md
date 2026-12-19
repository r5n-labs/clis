---
title: "Make verify trust git history over the task record"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/verify.ts
  - packages/ariadne/src/services/verify/**
  - packages/ariadne/src/services/evidence-integrity.ts
  - packages/ariadne/src/services/finished-gates.ts
  - packages/ariadne/src/services/task-history.ts
  - packages/ariadne/src/services/task-changes.ts
  - packages/ariadne/src/services/repo.ts
  - packages/ariadne/src/services/run-queue/integrate.ts
  - packages/ariadne/src/services/uninstall/kept.ts
  - packages/ariadne/src/commands/memory/verify.ts
  - packages/ariadne/src/domain/record.ts
  - packages/ariadne/tests/cli/verify-*.test.ts
  - packages/ariadne/tests/services/repo.test.ts
  - packages/ariadne/tests/domain/record.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
  - .ari/designs/make-verify-trust-git-history-over-the-task.md
lock:
  - packages/ariadne/tests/cli/verify.test.ts
  - packages/ariadne/tests/memory/verify.test.ts
  - packages/ariadne/tests/cli/run-integration.test.ts
  - packages/ariadne/tests/cli/workers-integration.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "A done task whose contract is rewritten after the finish (its check replaced by 'true', its scope widened to '**'), whose record is re-hashed to that contract with its evidence commands swapped and its final evidence's at and treeHash changed, and whose checked file is deleted in a later commit fails ari verify --base <ref before the task>, ari verify --base <finishing commit>, ari verify --all and plain ari verify in a clone whose remote-tracking refs hold the finishing commit but not the rewrite, each with exit 1, the problem 'the contract changed after the start or the last accepted change froze it; a done contract must not change', the problem 'the record changed after the task finished in <short commit>' naming the changed fields, and a failing checks gate that ran the command of the authoritative contract (test -f src/done.txt), never 'true'"
    checks: [verify-forgery, verify-unpushed]
  - id: "AC-2"
    text: "ari verify --base <ref> works on fork..HEAD with fork = git merge-base <ref> HEAD, and fails with Exit tag VerifyHistoryMissing and a hint to fetch the full history when a shallow clone lacks that merge base, or VerifyNoCommonHistory when a complete history has none; for each selected task it takes the authority record from the fork when the task was active, blocked or done there and otherwise from the first commit of the range whose record has a base, takes the finishing commit as the first commit (of the range, or of the history in --all) whose record of the same incarnation is done, and reports a problem for each of: a record whose history does not start with the authority's history; a base, contractHash, gatesHash or lockHashes that differs from the authority's without an amended event added after it whose detail names the new values; a contract at the authority commit whose hash differs from the authority record's; a contract at HEAD whose hash differs from the authoritative frozen hash (the authority's, or the one that the newest accepted amendment names); and a record that was done at the fork or at its finishing commit and changed afterwards in any field but notes, journalStats and knowledgeUsed; stageTestHashes, which every passed stage re-freezes, is not compared with the authority"
    checks: [verify-forgery]
  - id: "AC-3"
    text: "Checks and invariants are re-run from the authoritative contract (HEAD's when its hash equals the authoritative frozen hash, otherwise the authority commit's), every check that a passed stage expected to pass is re-run with the expectation of the last stage that ran it, and a command with the same text, expectation and timeout runs at most once per verify run, its result serving every task that names it; in --base and --all the locked gate compares the blobs of the locked paths in the base commit's tree with those in HEAD's tree, so no filter or line-ending conversion runs on either side, while after an accepted amendment, in local mode, and when the base commit is not in the clone it compares HEAD's working tree with the lock hashes of the newest amendment or of the authority record; a record whose lockHashes were rewritten to match a changed locked file fails with 'changed <path>'"
    checks: [verify-forgery]
  - id: "AC-4"
    text: "A task that was done at the fork and whose record is missing or not done at HEAD, a done record deleted in a commit of fork..HEAD (--base) or of the history of HEAD (--all, where an incarnation that is not done at HEAD counts even when a record with the same id exists, and the deletion log runs with renames off), and in local mode a done record deleted or reopened in the working tree each fail with the problem 'the record of done task <id> was deleted in <short commit>; a done task stays in .ari/tasks' or 'task <id> was done at <short commit> but is <status> now; a done task is final', including a task that locked config/prod.json, finished, and then had its contract and record deleted and the locked file changed, under --base <finishing commit>, --base <ref before the task> and --all; the uninstall hint for .ari and docs/reference.md say that deleting .ari/tasks makes ari verify --all report the done tasks it held"
    checks: [verify-deleted]
  - id: "AC-5"
    text: "Every selected task that is active or blocked has its scope recomputed from its base to HEAD (and to the working tree in local mode), and its locked files compared with the base when its contract locks any, whether or not it has evidence: an active task with no evidence and a committed or an uncommitted change outside its scope makes ari verify exit 1 with 'outside the scope: <path>' among its problems, while an unfinished tdd task whose red stage passed still reports only its scope gate"
    checks: [verify-unfinished, verify-unchanged]
  - id: "AC-6"
    text: "When the repository has remote-tracking refs, ari verify without --base or --all also verifies, with the rules of --base, every task whose record or contract changed in the commits that no remote-tracking ref holds (git rev-list HEAD --not --remotes), with the fork at the boundary of those commits (the merge base of the boundary commits when there are several); this covers the first push of a branch without an upstream and a branch rebased onto newer upstream work without re-checking that work; without remote-tracking refs it selects what it selects today, and ref stays null"
    checks: [verify-unpushed, verify-unchanged]
  - id: "AC-7"
    text: "Verify holds where the history of a task differs from the one it was made in: in a clone made with git clone --single-branch after a rebase or a squash, where the base commit is missing, a task with a lock list verifies without an error and fails only on a real change to a locked file; a squash commit that starts and finishes several tasks checks its paths against the union of their authoritative scopes, so two tasks squashed into one commit pass --base and --all while a path outside both fails; a later commit of the range that changes review.model or testGlobs passes --base for a task that finished earlier in the range; a task whose start, first stage and finish are separate commits and whose first stage adds a test file in its scope passes --base; and a locked file under a text eol=crlf attribute that did not change passes --base and --all"
    checks: [verify-shapes]
  - id: "AC-8"
    text: "A task that was done at the fork, whose contract is unchanged and whose record changed in the range only in notes, journalStats and knowledgeUsed gets only the continuity checks under --base and in local mode: its entry is ok with no gates, and none of its commands runs"
    checks: [verify-shapes, verify-unchanged]
  - id: "AC-9"
    text: "Every existing expectation of tests/cli/verify.test.ts, tests/memory/verify.test.ts, the run queue integration and the other callers of ari verify still holds: problem and detail messages, gate lists, the squash, rebase and shallow-clone cases, the pack that gained a gate after the finish and the in-process verify of the run queue"
    checks: [verify-unchanged, queue-unchanged, verify-callers]
  - id: "AC-10"
    text: "docs/reference.md and docs/design.md describe the fork, where verify takes the authority record, the finishing commit, the contract, the gates and the lock references from, which record fields may change after the finish, deleted and reopened done tasks, the missing-base and squash rules, the shared command results, the unpushed range of local mode and what verify still takes from the record on trust; packages/ariadne/AGENTS.md names the verify modules; the command drift test passes"
    checks: [verify-forgery, drift]
checks:
  verify-forgery:
    run: bun test packages/ariadne/tests/cli/verify-forgery.test.ts --timeout 30000
    expect: pass
    timeout: 300
  verify-deleted:
    run: bun test packages/ariadne/tests/cli/verify-deleted.test.ts --timeout 30000
    expect: pass
    timeout: 300
  verify-unfinished:
    run: bun test packages/ariadne/tests/cli/verify-unfinished.test.ts --timeout 30000
    expect: pass
    timeout: 300
  verify-unpushed:
    run: bun test packages/ariadne/tests/cli/verify-unpushed.test.ts --timeout 30000
    expect: pass
    timeout: 300
  verify-shapes:
    run: bun test packages/ariadne/tests/cli/verify-shapes.test.ts --timeout 30000
    expect: pass
    timeout: 600
  verify-unchanged:
    run: bun test packages/ariadne/tests/cli/verify.test.ts packages/ariadne/tests/memory/verify.test.ts --timeout 30000
    expect: pass
    timeout: 600
  queue-unchanged:
    run: bun test packages/ariadne/tests/cli/run-integration.test.ts packages/ariadne/tests/cli/workers-integration.test.ts --timeout 30000
    expect: pass
    timeout: 600
  verify-callers:
    run: bun test packages/ariadne/tests/cli/design.test.ts packages/ariadne/tests/cli/trust.test.ts packages/ariadne/tests/cli/workflow.test.ts packages/ariadne/tests/cli/memory.test.ts packages/ariadne/tests/cli/review.test.ts packages/ariadne/tests/cli/frozen-gates.test.ts packages/ariadne/tests/cli/uninstall.test.ts packages/ariadne/tests/services/repo.test.ts packages/ariadne/tests/domain/record.test.ts --timeout 30000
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
  attempts: 5
---
`ari verify` re-runs the commands of a done task, but it takes the contract, the frozen hashes and the lock hashes from files that the agent can rewrite. An agent that edits the contract and re-hashes the record after the finish, or deletes a done task's record and contract, passes every mode. This task makes verify take its authority from git: the record and contract at the fork or at the task's start commit, the first commit where the record is done, the locked blobs of the base commit and the history of deleted records. It also checks the scope of active tasks that have no evidence yet, verifies the unpushed commits in local mode, and keeps working in clones that miss a task's base, in multi-task squash commits and on files that git converts on checkout.

Verify with the forged-record scenario: finish a task, commit, rewrite the contract to 'run: true' and 'scope: ["**"]', re-hash the record, change the final evidence's time, delete src/done.txt and commit; every mode of ari verify exits 1 and names the changed contract, the changed record and the failing check. Then check a --single-branch clone of a squashed two-task branch with a lock list: --all passes.
