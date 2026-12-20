---
title: "Verify a push without re-running commands"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/verify.ts
  - packages/ariadne/src/services/verify/**
  - packages/ariadne/src/commands/memory/verify.ts
  - packages/ariadne/tests/cli/verify-push*.test.ts
  - packages/ariadne/tests/cli/verify-unpushed.test.ts
  - packages/ariadne/tests/helpers/verify-push*.ts
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - .ari/designs/verify-a-push-without-re-running-commands.md
lock:
  - packages/ariadne/tests/cli/verify.test.ts
  - packages/ariadne/tests/memory/verify.test.ts
  - packages/ariadne/tests/cli/verify-forgery.test.ts
  - packages/ariadne/tests/cli/verify-deleted.test.ts
  - packages/ariadne/tests/cli/verify-shapes.test.ts
  - packages/ariadne/tests/cli/verify-unfinished.test.ts
  - packages/ariadne/tests/cli/verify-recompute.test.ts
  - packages/ariadne/tests/cli/verify-regression.test.ts
  - packages/ariadne/tests/cli/verify-people.test.ts
  - packages/ariadne/tests/cli/verify-merged-ref.test.ts
  - packages/ariadne/tests/cli/verify-tool-caches.test.ts
  - packages/ariadne/tests/cli/verify-pushed-merges.test.ts
  - packages/ariadne/tests/cli/verify-coverage.test.ts
  - packages/ariadne/tests/cli/decisions-verify.test.ts
  - packages/ariadne/tests/cli/decisions-unpushed.test.ts
  - packages/ariadne/tests/cli/decisions-replay.test.ts
  - packages/ariadne/tests/cli/scope-ari-paths.test.ts
  - packages/ariadne/tests/cli/run-integration.test.ts
  - packages/ariadne/tests/cli/workers-integration.test.ts
  - packages/ariadne/tests/cli/run-resume-verify.test.ts
  - packages/ariadne/tests/memory/replay.test.ts
  - packages/ariadne/tests/cli/memory.test.ts
  - packages/ariadne/tests/cli/help.test.ts
  - packages/ariadne/tests/cli/hooks.test.ts
  - packages/ariadne/tests/cli/install.test.ts
  - packages/ariadne/tests/cli/trust.test.ts
  - packages/ariadne/tests/cli/design.test.ts
  - packages/ariadne/tests/cli/workflow.test.ts
  - packages/ariadne/tests/cli/review.test.ts
  - packages/ariadne/tests/cli/command-drift.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "Plain ari verify (VerifyMode { kind: 'local' }) starts no command of a gate, whatever it selects (the active task, the done tasks with an uncommitted change, the tasks of the commits that no remote-tracking ref holds) and whether or not the configuration is trusted: no contract check or invariant, no command gate of a pack and no regression gate, so no base worktree and no regression.setup, and therefore no checkout state and no checkout hash; tests/cli/verify-push.test.ts pins this structurally and never with a wall-clock budget: on fixtures that together hold the checks and an invariant of a done task, the checks that an active task's passed stage ran, a command gate of a project pack and a bugfix task's regression gate with regression.setup, all under ARI_TRUST_CONFIG=1, every one of those commands calls a recording shim on the PATH of the CLI subprocess (passed through the subprocess env, never by changing process.env.PATH, and keeping the GIT_CONFIG_* variables), and a git wrapper on the same PATH records every 'worktree add' and 'write-tree'; plain ari verify records none of them, while ari verify --base <fork> on the same fixtures records each of those commands, a 'worktree add' for the regression gate and a 'write-tree' for the checkout state"
    checks: [verify-push]
  - id: "AC-2"
    text: "Each gate that ari verify --base would re-run in the same checkout but plain ari verify skips (a checks or invariants gate with a check to re-run, a regression gate that verify would evaluate in a base worktree, and a trusted command gate of a pack that is not a review command) is listed in its task's attested as { gate, stage, reason }, with gate 'checks', 'invariants', 'regression' or 'command', the stage whose evidence verify would re-run it for, and a reason that says that it was not re-run before the push and names ari verify --base <ref> as the mode that re-runs it; the JSON report and the text output hold one such entry per gate kind and stage of a task, however many checks or command gates it covers (seven checks of one stage give one entry and one line), the text in the existing form '  attested: <gate> (<stage>): <reason>'; every attested entry that verify lists today (approvals and their signatures, review verdicts, a configuration that is not trusted here, expected failures of earlier stages, tests-unchanged, ignored or retraced designs, the base and lock reasons, a squash commit's scope) is still listed as before in every mode; a notes-only task, a done task without evidence and a deleted, reopened or replaced done task get no such entry, because verify re-runs none of their commands in any mode"
    checks: [verify-push]
  - id: "AC-3"
    text: "A gate that plain ari verify skips is not in its task's gates, so it never counts as passed there, adds no problem and never makes the task fail: a task's ok and verify's exit code depend only on its problems, the gates that verify settled without a command and the uncovered changes, so a task whose only reasons to fail are command outcomes passes the pre-push hook and fails CI's ari verify --base <ref>; a regression test in tests/cli/verify-push.test.ts proves both modes on one fixture, a done task whose recorded check fails at HEAD because a later unpushed commit removed the file that it checks: plain ari verify exits 0 and reports the task ok, without a checks gate and with the checks gate attested as AC-2 says, while ari verify --base <fork> on the same commit exits 1, lists the task in failed and reports its checks gate { recorded: true, current: false, ok: false } with the detail 'works should pass but exited with 1'; an invariant, a command gate and a regression gate that fail at HEAD behave the same way in both modes"
    checks: [verify-push]
  - id: "AC-4"
    text: "Every finding that plain ari verify makes without a command stays exactly as it is, with exit code 1 and the same problem and gate detail texts, and starts no command (the recording shim and the git wrapper of AC-1 record nothing): selection, the records and contracts against git, frozen values, continuity, evidence integrity, scope, locks, coverage, deleted and reopened done tasks, configuration changes, signatures and the design gate's local-tier check; tests/cli/verify-push-findings.test.ts proves it with the shim for (a) a done task whose contract and record were rewritten in an unpushed commit (the frozen contract hash and the record changed after the finish), (b) a change committed after the finish that no task's scope and window covers while requireTask is true (uncovered), (c) a done task deleted or reopened in the working tree, (d) an unsigned decision while decisions.signing is required at the fork, (e) a change outside an active task's scope, (f) a change to a file that a task locks and (g) a structured design that repeats a local knowledge entry, which fails plain ari verify's artifact gate with the local-copy message while ari verify --base leaves that check out; the locked suites keep pinning the same findings unchanged: verify.test.ts (damaged done tasks in every mode), memory/verify.test.ts (a done task without evidence), verify-forgery.test.ts (evidence against the gates the task started under, and the working tree against the committed lock hashes), verify-coverage.test.ts (plain ari verify over the unpushed commits), verify-deleted.test.ts (the working tree reopened or deleted a record), decisions-verify.test.ts and decisions-unpushed.test.ts (signatures), verify-unfinished.test.ts (scope and locks of an active task) and verify-people.test.ts (a hand-written sdlc record without approvals or design)"
    checks: [verify-push-findings, verify-unchanged, gates-unchanged, decisions-unchanged]
  - id: "AC-5"
    text: "ari verify --base <ref> and ari verify --all re-run every command that they re-ran before this task, in the same order (the order the tasks started, the fork's first), each distinct command once, under the checkout guard, and report the same gates, details, problems and attested entries; ari verify --replay is unchanged; ari run --all's integration still calls verify with { kind: 'base' } from services/run-queue/integrate.ts, which this task does not change, so it still re-runs the checks on the combined tree and keeps a task whose check fails there in integration; the locked suites pass unchanged: verify.test.ts, memory/verify.test.ts, verify-forgery.test.ts (the order, the checkout guard and one run per shared command), verify-recompute.test.ts (command gates and trust), verify-regression.test.ts (regression gates and regression.setup), verify-deleted.test.ts, verify-shapes.test.ts, verify-merged-ref.test.ts, verify-tool-caches.test.ts, decisions-replay.test.ts, scope-ari-paths.test.ts, memory/replay.test.ts, run-integration.test.ts, workers-integration.test.ts, run-resume-verify.test.ts and verify-coverage.test.ts (the run queue under requireTask)"
    checks: [verify-unchanged, gates-unchanged, decisions-unchanged, queue-unchanged, callers-unchanged]
  - id: "AC-6"
    text: "The JSON document only gains keys: the report's top-level keys stay exactly configChanges, failed, mode, ref, tasks and uncovered, as memory.test.ts and verify-coverage.test.ts pin, mode stays 'local' and ref null for plain ari verify, each task entry keeps task, status, stage, ok, gates, problems and attested, each gate keeps gate, recorded, current, ok and details, and each attested entry keeps gate, stage and reason with their types; a new key may appear only in a task entry or an attested entry; no flag and no configuration key is added, so ari verify keeps --all, --base, --replay and --since (help.test.ts), and the git hooks that ari install --git-hooks writes and the lefthook lines it prints still run plain ari verify (hooks.test.ts, install.test.ts)"
    checks: [verify-push, callers-unchanged, gates-unchanged]
  - id: "AC-7"
    text: "docs/design.md, docs/reference.md, README.md and packages/ariadne/AGENTS.md describe the new local mode: plain ari verify, the pre-push hook, starts no command, decides everything that needs none exactly as before (selection, the records and contracts against git, frozen values, continuity, evidence integrity, scope, locks, coverage, deleted and reopened done tasks, configuration changes, signatures and the design gate's local-tier check), lists each gate that it did not re-run under attested with its reason and the pointer to ari verify --base <ref>, and passes a task whose only failures would be command outcomes, which CI's ari verify --base <ref> fails; docs/design.md changes the 'Plain ari verify, the pre-push hook' entry, 'What runs', 'Decide, then run' and 'One checkout, guarded' where they speak of every mode, What verify takes on trust (the new attested case) and the cost paragraph, which no longer says '(the pre-push hook included)'; docs/reference.md changes the ari verify row, the verify sections that describe local mode and What verify trusts (the new reason); README.md's git hooks row says that pre-push runs ari verify without re-running any command, and an upgrade note says that the hook no longer re-runs commands, so CI must run ari verify --base <ref>, and that a repository that wants the commands re-run at push time puts ari verify --base <upstream> in its pre-push hook; packages/ariadne/AGENTS.md says which verify modules leave the commands out in local mode and still names isTrusted, runConfigSpecs and services/verify/; no document says that the pre-push hook or plain ari verify re-runs a command or makes a base worktree; a new documentation test, tests/cli/verify-push-docs.test.ts, asserts these texts and the absence of '(the pre-push hook included)', the locked documentation tests of verify-forgery.test.ts, verify-recompute.test.ts and verify-deleted.test.ts still pass, and the locked command drift test passes"
    checks: [docs, verify-unchanged, gates-unchanged]
  - id: "AC-8"
    text: "tests/cli/verify-unpushed.test.ts, which pins a local-mode command re-run today, changes on purpose and only in its first test, 'verifies the commits that no remote-tracking ref holds in a clone of the finished task': its assertion that plain ari verify reports the checks gate { current: false, details: ['works should pass but exited with 1'] } becomes the assertion that no checks gate is in gates and that the checks gate is attested as AC-2 says, while it keeps exit code 1, failed, mode 'local', ref null and both problems, and the same test or a new one in that file runs ari verify --base on the pushed commit in the clone and asserts the failing checks gate with that detail; the file keeps every other test and assertion; no other existing test changes; every new behaviour of AC-1 to AC-4 has a regression test that fails on the code before this task"
    checks: [verify-unpushed, verify-push]
checks:
  verify-push:
    run: bun test packages/ariadne/tests/cli/verify-push.test.ts --timeout 30000
    expect: pass
    timeout: 900
  verify-push-findings:
    run: bun test packages/ariadne/tests/cli/verify-push-findings.test.ts --timeout 30000
    expect: pass
    timeout: 900
  verify-unpushed:
    run: bun test packages/ariadne/tests/cli/verify-unpushed.test.ts --timeout 30000
    expect: pass
    timeout: 600
  verify-unchanged:
    run: bun test packages/ariadne/tests/cli/verify.test.ts packages/ariadne/tests/memory/verify.test.ts packages/ariadne/tests/cli/verify-forgery.test.ts packages/ariadne/tests/cli/verify-deleted.test.ts packages/ariadne/tests/cli/verify-shapes.test.ts packages/ariadne/tests/cli/verify-unfinished.test.ts --timeout 30000
    expect: pass
    timeout: 900
  gates-unchanged:
    run: bun test packages/ariadne/tests/cli/verify-recompute.test.ts packages/ariadne/tests/cli/verify-regression.test.ts packages/ariadne/tests/cli/verify-people.test.ts packages/ariadne/tests/cli/verify-merged-ref.test.ts packages/ariadne/tests/cli/verify-tool-caches.test.ts packages/ariadne/tests/cli/verify-pushed-merges.test.ts packages/ariadne/tests/cli/verify-coverage.test.ts --timeout 30000
    expect: pass
    timeout: 900
  decisions-unchanged:
    run: bun test packages/ariadne/tests/cli/decisions-verify.test.ts packages/ariadne/tests/cli/decisions-unpushed.test.ts packages/ariadne/tests/cli/decisions-replay.test.ts packages/ariadne/tests/cli/scope-ari-paths.test.ts --timeout 30000
    expect: pass
    timeout: 900
  queue-unchanged:
    run: bun test packages/ariadne/tests/cli/run-integration.test.ts packages/ariadne/tests/cli/workers-integration.test.ts packages/ariadne/tests/cli/run-resume-verify.test.ts --timeout 30000
    expect: pass
    timeout: 900
  callers-unchanged:
    run: bun test packages/ariadne/tests/memory/replay.test.ts packages/ariadne/tests/cli/memory.test.ts packages/ariadne/tests/cli/help.test.ts packages/ariadne/tests/cli/hooks.test.ts packages/ariadne/tests/cli/install.test.ts packages/ariadne/tests/cli/trust.test.ts packages/ariadne/tests/cli/design.test.ts packages/ariadne/tests/cli/workflow.test.ts packages/ariadne/tests/cli/review.test.ts --timeout 30000
    expect: pass
    timeout: 900
  docs:
    run: bun test packages/ariadne/tests/cli/verify-push-docs.test.ts packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
Plain `ari verify` is the pre-push hook (the `pre-push` hook that `ari install --git-hooks` writes, and the lefthook line it prints). It re-runs every command behind the gates of every task that the unpushed commits touch, one after another: each contract check and invariant (`services/verify/reproduce.ts`, through `runSpecs`), each regression gate in a base worktree and each command gate of a pack (`services/verify/recompute.ts`), with a hash of the whole checkout before the first command and after each (`services/verify/checkout.ts`). Pushing a branch with two done tasks (7 and 9 checks, 3 shared invariants) took the hook about 487 seconds, twice. Over SSH the push then fails, because git reads the remote's refs before it runs the hook and the remote closes the idle connection. It buys no authority: the hook is early feedback, `git push --no-verify` skips it, and CI's `ari verify --base <ref>` is the boundary that re-runs the commands.

This task makes local mode start no command at all, while it decides everything that needs no command exactly as before. Each gate that `--base` would have re-run is listed under the task's `attested`, with a reason that points to `ari verify --base <ref>`, one entry and one text line per gate kind and stage. A skipped gate neither passes nor fails, so a task whose only failures are command outcomes passes the hook and fails CI. `--base`, `--all`, `--replay` and the integration of `ari run --all` (which calls verify with `{ kind: "base" }` from `services/run-queue/integrate.ts`, outside this task's scope) are unchanged. No flag and no configuration key is added: a repository that wants the commands re-run at push time puts `ari verify --base <upstream>` in its hook, and the docs say so. The design is `.ari/designs/verify-a-push-without-re-running-commands.md`; it records the baseline below and the same measurement with the new code, on a clone of such a two-task branch whose remote-tracking refs do not hold its commits.

Baseline, measured with the code before this task on a clone of that branch (6 unpushed commits, both tasks done at stage review): plain `ari verify --json` with `ARI_TRUST_CONFIG=1` started 19 distinct commands in this order: the 7 `bun test` checks of the first task, `bun check`, `bun biome check packages/ariadne`, `bun run lint:size`, then the 9 `bun test` checks of the second task; no base worktree (neither task has a regression or command gate) and 20 checkout states (one before the first command and one after each), each of them a `git add --all` and a `git write-tree` in a temporary index, among 324 git calls, 86 of them before the first checkout state. With a `bun` stand-in on `PATH` that records each command and exits at once, the whole run took 47.7 seconds at a load average of about 80 to 95 on 16 cores: 7.9 seconds before the first checkout state and about 1.5 to 2.5 seconds for each checkout state. With the real commands, at a load average of 120 to 155, the first command started 13 to 16 seconds after the start and was still running 152 seconds later, when the run was interrupted.

Only one existing test changes on purpose: the first test of `tests/cli/verify-unpushed.test.ts`, which asserts that plain `ari verify` re-ran the check of a rewritten done task (`works should pass but exited with 1`); it asserts the attested entry instead and keeps its problems, and the same scenario under `--base` keeps the failing check. Every other test that runs plain `ari verify` asserts only findings that need no command, and is locked with the suites that pin `--base`, `--all`, `--replay`, the integration of the run queue, the JSON keys, the options of `ari verify` and the git hook lines.

A reviewer verifies it with the new tests: `tests/cli/verify-push.test.ts` (the recording shim and git wrapper on the subprocess `PATH`: plain `ari verify` records no command, no `worktree add` and no `write-tree` where `--base` records each; the attested entries, one per gate kind and stage in the JSON and the text; one fixture whose check now fails passing plain `ari verify` and failing `--base`), `tests/cli/verify-push-findings.test.ts` (each finding that needs no command still fails plain `ari verify`, with no command recorded, the design's local-copy check included) and `tests/cli/verify-push-docs.test.ts`. Each fails on the code before this task, where plain `ari verify` starts the commands. The locked suites pass unchanged.
