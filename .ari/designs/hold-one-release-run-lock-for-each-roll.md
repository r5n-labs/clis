# Hold one release run lock for each roll, resume or abort

## Problem
TLA+ model checking of the sisyphus release path found four interleavings in which two release runs in the same worktree destroy each other's work. Every ledger write is atomic (`.write.lock` plus an `updatedAt` compare-and-swap in `release-ledger/storage.ts`), but nothing serialises a whole run: `sis roll`, `sis roll --resume` and `sis roll --abort` read the ledger, act on Git and the remote, and only write back much later.

- **V1.** A roll that fails before its own push rolls back (`release/rollback.ts` checks only its own session) and resets the branch and deletes tags that a concurrent `--resume` has already pushed.
- **V2 (reproduced).** Abort loads the ledger with the push pending; another process marks the push started and pushes; abort's `hasExternalProgress()` reads its stale copy, runs `git reset --keep` and deletes the tags, and only its final `remove()` notices the change.
- **V3.** Abort's `ls-remote` (`settleUnappliedPush`) sees nothing, a push that another process had already marked started lands, abort marks it not applied, removes the ledger and discards the release: refs on the remote, no ledger, no local commit.
- **V4.** Two rolls pass preflight; A creates `active.json`, bumps versions and deletes the stones; B's `ReleaseLedger.create` fails and B's catch path (`restoreLocalState` in `commands/roll-release.ts`) rewrites every snapshot stone and `.sisyphus/config.json`, so released stones come back and `lastStone` reverts.

Maintainers who rerun a stuck CI job, or who run `--abort` while a release is still running, lose a release commit and tags that have already reached the remote, or release stones twice.

## Context
- `release-ledger/write-lock.ts` already implements an exclusive file lock with an owner sidecar, hard-link acquisition, pid plus process start-time liveness and recovery of a lock whose owner died. It is hard-wired to `<release dir>/.write.lock`.
- CI caches or uploads `$(git rev-parse --git-path sisyphus/release)` between attempts (`ci/templates/*/sis-release.yml`, `docs/github-actions.md`), and the templates delete restored `.write.lock*` files because a lock from another runner reads as an unknown host. Anything placed inside that directory is restored on another host.
- `ReleaseLedger.persist` already refuses a write when `updatedAt` on disk differs from the in-memory copy; `remove()` and `complete()` do the same. `persist` also re-validates the package manifests, but abort loads the ledger with `verifyFiles: false` precisely so a ledger whose files are broken can still be abandoned, so a claim must not go through `persist`.
- The package rules: commands return or throw `Exit` with a `_tag`; tests run the CLI at the public boundary and pass command shims through a subprocess `env`.
- mutation-checks-of-git-or-release: release tests stay inside their fixtures; the new tests use the existing `releaseFixtureFactory` with a local bare remote, and the git shim lives under the fixture's `.git`.
- a-test-that-fails-once-on: the new race tests are deterministic (the shim fires once at one named git command), not timing-based.

## Options
1. **Claim before discard only.** Abort and rollback rewrite the ledger under the compare-and-swap before they reset or delete tags. Cheap, but the model (`fix-claim-before-discard`) shows it does not close V3: the other process's push was marked started before abort loaded the ledger, so no write ever conflicts, and it does not stop a process that loads the ledger after the claim.
2. **One run lock for every mutating run, plus claim-before-discard and a guarded restore.** Generalise the write lock to any lock path and subject, take a `release-run.lock` around a release, a publish-only release, `--resume` and `--abort` before they read the stones or the ledger, and hold it until the run exits. Abort and rollback still claim the ledger before they discard anything, and a roll restores local metadata only after it created its own ledger. Costs one more lock file and one extra ledger write in abort and rollback.
3. **A blocking (waiting) run lock.** Same as 2, but a second run waits instead of failing. Waiting hides the conflict in CI, can hang behind an interactive prompt in the other run, and a stale-but-live holder would block forever.

## Decision
Option 2. The run lock is what closes all four interleavings between sisyphus processes: no second release, resume or abort can start while one holds it, and V3 cannot happen because no other sisyphus process can push while abort holds the lock (this is the finding's "abort refuses a started push unless the run lock shows no live owner": abort holding the lock is that proof). The lock is non-blocking and fails with `Exit` tag `ReleaseInProgress`, so a conflict is visible and nothing changes; a lock whose owner has exited is recovered by the existing liveness machinery.

The lock lives at `$(git rev-parse --git-path sisyphus/release-run.lock)`, beside the ledger directory rather than inside it as the finding suggested: the CI templates carry the ledger directory to other runners, where a restored run lock would read as an unknown host and block every retry. Placing it outside avoids touching the CI templates and the shared release workflow.

The lock is taken in `services/release/abort.ts` and `services/release/resume.ts` (so the `ReleaseOrchestrator.abort` and `.resume` APIs hold it too) and in `commands/roll.ts` around the release and publish-only paths, before `assertNoActiveRelease` and the stone listing; dry runs and `--pr` do not take it. The lock is not re-entrant, so it is never nested.

Defence in depth for processes that do not take the lock (older sisyphus versions, scripts): `ReleaseLedger.claim()` rewrites the ledger with a new `updatedAt` under the compare-and-swap, without re-validating package files or artefacts (unlike `persist`), so abort's unverified load still works. Abort runs its read-only checks (ledger load, push settlement, external progress, release commit and HEAD), then claims, then resets and deletes tags; rollback claims after its validation and before it touches refs. A failed claim throws `Exit` tag `ReleaseLedgerChanged` and keeps the commit, tags and ledger for `--resume`. `executeRelease` rethrows without rollback or restore when `initializeExternalRelease` failed, because nothing local has changed yet and the files may now belong to another run.

## Acceptance criteria
- AC-1: A release, a publish-only release, `--resume` and `--abort` hold one run lock from before they read the stones or the ledger until they exit; while another live process holds it, abort, resume, a publish-only release and a new roll fail with `_tag` `ReleaseInProgress` and change nothing; after the holder releases it abort succeeds and the lock is gone; a killed holder's lock is recovered; a dry run does not take it.
- AC-2: Abort claims the ledger under the compare-and-swap after its read-only checks and before `git reset` or tag deletion, so a push that another process marked started and performed after abort loaded the ledger leaves the release commit, tag and ledger in place; the claim skips file verification, and a stale claim fails with `LedgerChangedError` without changing the ledger.
- AC-3: A failed roll's rollback claims the ledger the same way, so a roll that fails before its own push while another process pushed keeps its release commit, tags and ledger.
- AC-4: A roll whose ledger creation fails because another process created the ledger and deleted the stones does not rewrite the stones or `.sisyphus/config.json`, leaves the manifest and HEAD unchanged and releases the run lock.
- AC-5: Existing release, publish-only, resume, abort, ledger and write-lock behaviour is unchanged.

## Scope
- `services/release-ledger/write-lock.ts`, `types.ts`: the lock takes a lock path and a subject (`LockSubject`) for its messages; a held lock throws `LockHeldError`, a compare-and-swap conflict throws `LedgerChangedError` (both subclasses of `ReleaseLedgerError`, so existing callers, messages and the `.write.lock` file names are unchanged).
- `services/release-ledger/ledger.ts`, `storage.ts`, `index.ts`: `ReleaseLedger.claim()`, the new error classes, and barrel exports.
- `services/release/run-lock.ts` (new), `abort.ts`, `resume.ts`, `rollback.ts`, `services/ReleaseOrchestrator.ts` (`withRunLock`).
- `commands/roll.ts`, `commands/roll-release.ts`.
- Tests: `tests/commands/roll-release-lock.test.ts` with helpers `tests/helpers/release-race.ts` (a git shim that fires an interloper once at a named git command, and a lock holder), `release-interloper.ts`, `release-run-lock-holder.ts`; one claim test in `tests/services/ReleaseLedger.test.ts`.
- Docs: `docs/commands.md`, `packages/sisyphus/AGENTS.md`.
- Left alone: `roll --pr` (it does not create a ledger), the CI templates and `.github/workflows/release.yml` (the lock is outside the carried directory), the ledger schema.

## Risks and open questions
- A process killed on another host while it shares the Git directory (network file systems) leaves a lock that reads as an unknown host; the error names the lock path, and the existing write lock already behaves this way.
- The interactive confirmation prompt runs inside the lock, so a person who leaves the prompt open blocks other runs; they fail fast with `ReleaseInProgress` rather than wait.
- Claim-before-discard does not stop a process that ignores the run lock and loads the ledger after the claim; only the run lock covers that, which is why both exist.
- A release run by an older sisyphus without the run lock is protected only by the claims.
- A `git push` child that outlives a SIGKILLed sisyphus could still land after the lock is recovered; abort's `ls-remote` would then miss it, as before this change.
