---
title: "Hold one release run lock for each roll, resume or abort"
pack: "autonomous"
priority: "high"
scope: ["packages/sisyphus/src/services/release/**", "packages/sisyphus/src/services/release-ledger/**", "packages/sisyphus/src/services/ReleaseOrchestrator.ts", "packages/sisyphus/src/commands/roll*.ts", "packages/sisyphus/tests/**", "packages/sisyphus/docs/**", "packages/sisyphus/README.md", "packages/sisyphus/AGENTS.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "A release, a publish-only release, 'sis roll --resume' and 'sis roll --abort' hold one run lock in the worktree's Git directory from before they read the stones or the ledger until they exit; while another live process holds it, abort, resume, a publish-only release and a new roll fail with _tag ReleaseInProgress and leave HEAD, the release tags, the remote and the ledger bytes unchanged; once the holder releases it, abort succeeds and the lock file is gone; a lock whose holder was killed is recovered; a dry run does not take it"
    checks: [regression]
  - id: "AC-2"
    text: "Abort claims the ledger with an updatedAt compare-and-swap write after its read-only checks and before git reset or tag deletion, so when another process that ignores the run lock marks the push started and pushes after abort loaded the ledger, abort exits 1 and keeps the release commit at HEAD, the release tag and the ledger with the push started; the claim does not re-check package files or artefacts, so a ledger loaded without file verification can still be claimed, and a stale claim fails with LedgerChangedError and leaves the ledger bytes unchanged"
    checks: [regression, ledger]
  - id: "AC-3"
    text: "The rollback of a failed roll claims its ledger the same way before it resets the branch or deletes tags, so a roll that fails before its own push while another process has marked the push started and pushed keeps its release commit and tags and the ledger with the push started"
    checks: [regression]
  - id: "AC-4"
    text: "A roll whose ReleaseLedger.create fails, because another process created the active ledger and deleted the stones after preflight, does not rewrite the stones or .sisyphus/config.json, leaves the package manifest and HEAD unchanged and releases the run lock"
    checks: [regression]
  - id: "AC-5"
    text: "Existing release, publish-only, resume, abort, ledger and ledger write-lock behaviour is unchanged"
    checks: [flows, ledger]
checks:
  regression:
    run: bun test packages/sisyphus/tests/commands/roll-release-lock.test.ts --timeout 120000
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
TLA+ model checking of the sisyphus release path found that nothing serialises whole release runs. The ledger's writes are atomic under `.write.lock` with an `updatedAt` compare-and-swap, but `sis roll`, `--resume` and `--abort` each read the ledger, act on Git and the remote, and write back much later, so two runs in one worktree interleave:

- **V1.** A roll that fails before its own push rolls back (reset, tag deletion) although a concurrent `--resume` already pushed those refs.
- **V2 (reproduced).** `--abort` loads the ledger with the push pending; another process marks the push started and pushes; abort still resets the branch and deletes the tags, and only its final `remove()` fails.
- **V3.** Abort's `ls-remote` sees nothing, a push already marked started by another process lands, and abort marks it not applied, removes the ledger and discards the local release: refs on the remote, no ledger, no local commit.
- **V4.** Two rolls pass preflight; A creates the ledger and deletes the stones; B's ledger creation fails and its catch path rewrites every snapshot stone and `.sisyphus/config.json`, resurrecting released stones.

The fix holds one run lock (the write lock's owner and pid-liveness machinery, at `.git/sisyphus/release-run.lock`) for every mutating run, makes abort and rollback claim the ledger under the compare-and-swap before they discard anything, and restores local state only after this invocation created its ledger. Verify with the `regression` check: it fails on the previous code (HEAD reset, tag deleted, stone resurrected, no ReleaseInProgress), and the `ledger` check pins that a claim skips file verification, as abort's unverified load requires.
