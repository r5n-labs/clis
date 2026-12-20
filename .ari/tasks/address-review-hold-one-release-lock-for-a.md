---
title: "Address review: Hold one release lock for a whole roll, resume or abort"
pack: "basic"
priority: "high"
scope: ["packages/sisyphus/src/services/release/**", "packages/sisyphus/src/services/release-ledger/**", "packages/sisyphus/src/ci/templates/**", "packages/sisyphus/tests/**", "packages/sisyphus/docs/**", "packages/sisyphus/AGENTS.md", "packages/sisyphus/README.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "While another live process holds the release run lock and the ledger records the push as started, 'sis roll --abort' fails with _tag ReleaseInProgress before it inspects the remote, so a git shim at abort's ls-remote that lands the push after the remote showed nothing never fires, and HEAD, the release tag and the ledger with the push started are unchanged (finding V3)"
    checks: [regression]
  - id: "AC-2"
    text: "A release whose sis process is killed while its git push still runs leaves a record of that push process beside the run lock; while that process is alive, 'sis roll --abort' and 'sis roll --resume' fail with _tag ReleaseInProgress and keep HEAD, the release tag and the ledger; once it has exited, resume reconciles the landed push, completes the release and removes the record"
    checks: [regression]
  - id: "AC-3"
    text: "When the run lock cannot be released after a successful release, the command still exits 0, stdout carries exactly one JSON document with status completed and the failure is a warning on stderr; after a failed release it reports the original error with its _tag and warns about the lock on stderr"
    checks: [regression]
  - id: "AC-4"
    text: "The GitHub release template's reset step removes the run lock, its owner and claim sidecars and the push record, and the ReleaseInProgress hint and docs say that a lock of an exited process is recovered automatically only on the same host and name the lock path to remove otherwise"
    checks: [templates, regression]
  - id: "AC-5"
    text: "Existing release, publish-only, resume, abort, ledger, ledger write-lock and release template behaviour, and the first round's run lock and ledger claim tests, are unchanged"
    checks: [regression, flows, ledger, templates]
checks:
  regression:
    run: bun test packages/sisyphus/tests/commands/roll-release-lock.test.ts packages/sisyphus/tests/commands/roll-release-lock-recovery.test.ts --timeout 120000
    expect: pass
    timeout: 900
  templates:
    run: bun test packages/sisyphus/tests/ci/release-template.test.ts --timeout 120000
    expect: pass
    timeout: 600
  flows:
    run: bun test packages/sisyphus/tests/commands/roll-push-rejected.test.ts packages/sisyphus/tests/commands/roll.test.ts packages/sisyphus/tests/commands/roll-resume-fresh-checkout.test.ts packages/sisyphus/tests/services/release-orchestrator-flow.test.ts packages/sisyphus/tests/services/release-orchestrator-resume.test.ts packages/sisyphus/tests/services/release-orchestrator-npm.test.ts packages/sisyphus/tests/services/release-push-reconcile.test.ts --timeout 120000
    expect: pass
    timeout: 1200
  ledger:
    run: bun test packages/sisyphus/tests/services/ReleaseLedger.test.ts packages/sisyphus/tests/services/release-write-lock.test.ts --timeout 120000
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check packages/sisyphus
  - bun run lint:size
budget:
  attempts: 3
---
Follow-up to the approved review of "Hold one release run lock for each roll, resume or abort" (TLA+ findings V1 to V4, all closed). The reviewer listed five minor issues; this task addresses them.

- **V3 test.** The findings asked for a regression test with a shim at abort's `ls-remote`. It holds the run lock in another process, leaves a ledger whose push is started, and runs abort with a git shim that, after the real `ls-remote` saw nothing, lands the push. Abort must be refused before the shim fires.
- **Orphaned push (pre-existing).** If sis is killed while `git push --atomic` runs, the child survives, and the next `--abort` recovers the dead owner's lock, sees nothing on the remote, marks the push not applied and discards the release while the push lands. The atomic push now runs through `Bun.spawn`, and its process identity (host, pid, start time, from the write lock's liveness machinery) is recorded at `release-run.lock.push` while it runs. Every run that takes the run lock refuses with `ReleaseInProgress` while a recorded push process is alive, and removes the record of one that exited. A crash between the spawn and the record write is the remaining, very small window.
- **Lock release failure.** `withReleaseRunLock` no longer turns a failed lock release into an exit 1 after a completed report, or wraps a failed run's typed `Exit` in an `AggregateError`; it warns on stderr instead.
- **Cross-host lock.** The hint and docs now say automatic recovery needs the same host and name the path; the generated GitHub release template's reset step removes the run lock files, so a persistent `.git` on a containerised runner whose hostname changes cannot block the next job. The repository's own `.github/workflows/release.yml` runs on GitHub-hosted `macos-latest`, a fresh VM per job, and is owned elsewhere, so it is left alone; GitLab uses `GIT_STRATEGY: clone` and caches only the ledger directory.
- **Leftover file.** `.ari/tasks/hold-one-release-lock-for-a-whole-roll.json` is untracked and is never staged.

Verify with the `regression` check, which fails on the first round's code (abort not refused, abort discards the release while the orphaned push lands, exit 1 after a completed release, `_tag` lost), and the `templates` check.
