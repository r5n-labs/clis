# Give the stale-release follow-up clone a git identity

## Problem

Pull request #204 fails two required CI jobs, Linux Tests and Ariadne Verify, on the same four cases of `packages/sisyphus/tests/commands/roll-pr-stale.test.ts`: 'never carries a sound release at the base tip because of local files that only the current branch ignores' and 'neither fails nor carries a sound release at the base tip because of the current branch's submodule commit', each with dry run false and true. All four call `landFixFromAnotherClone`, which clones the fixture's bare origin into a fresh directory and then commits there through `landCommit`. That clone has no `user.email` or `user.name`. On macOS git falls back to the account's full name and host, so the cases pass on a developer machine; the ubuntu-latest runner account has no name, so `git commit` exits 128 with 'Author identity unknown ... empty ident name not allowed' and the cases fail before any assertion runs. Ariadne Verify re-runs the `stale` check of the done task carry-an-unpublishable-release-into-the-next-release on ubuntu-latest, so that frozen check fails there too. The production carry code is not at fault.

## Context

- `addLocalSubmodule` in the same test file already sets a test `user.email`, a test `user.name` and `commit.gpgsign false` on the repository it creates before committing there, and other sisyphus fixtures (tests/services/ReleaseSource.test.ts, release-orchestrator-npm.test.ts) do the same; the main fixture's repository gets its identity from the shared `releaseFixtureFactory`.
- `landCommit` in `packages/sisyphus/tests/helpers/stale-release.ts` is shared with other cases whose repositories already carry an identity, so the helper itself need not change.
- The done task's contract is frozen; its `stale` check must pass on Linux, and only the test may change, not the contract.
- the-test-preload-sets-protocol-file: the preload sets git configuration through `GIT_CONFIG_COUNT`, which outranks repository config; identity keys are not among them, so repository-level `user.*` config takes effect in the clone.
- never-check-out-an-older-commit: explains why the carry judges releases in a detached worktree; the follow-up clone exists so the fix lands from a separate checkout, which this change keeps.

## Options

1. Set the identity in the follow-up clone, through a local `configureIdentity(dir)` helper in the test file that `addLocalSubmodule` reuses. Cost: a few lines in one test file; no production or shared helper change.
2. Pass `-c user.name=... -c user.email=...` inside `landCommit` in the shared helper. Cost: changes a helper shared with the done task's other tests and with roll-publish-refusal tests, which the frozen task scoped, and hides identity setup in every caller.
3. Set `GIT_AUTHOR_NAME`/`GIT_COMMITTER_NAME` in `process.env` for the test file. Cost: leaks into the CLI under test, whose own commits would then carry a different identity than in production, and AGENTS.md asks to keep env changes out of the test process.

## Decision

Option 1. It fixes the cause where it arises, the one fresh clone without an identity, matches how this file already treats its other fresh repository, and leaves production code, the shared helpers and every assertion as they are.

## Acceptance criteria

- AC-1: `landFixFromAnotherClone` gives its clone `user.email`, `user.name` and `commit.gpgsign false` through one local helper that `addLocalSubmodule` also uses, and the whole stale test file passes on ubuntu-latest and in `oven/bun:1.4.5`, where the four guard cases failed before.
- AC-2: nothing under packages/sisyphus/src or packages/sisyphus/tests/helpers changes, no test case changes its name or assertions, the done contract stays byte for byte against e1535de6, and `bun check`, `bun biome check packages/sisyphus` and `bun run lint:size` pass.

## Scope

Only `packages/sisyphus/tests/commands/roll-pr-stale.test.ts` (a `configureIdentity` helper inside the describe block, called by `addLocalSubmodule` and `landFixFromAnotherClone`) and this design. `cloneOrigin` stays as it is: its clones run the CLI, whose behaviour without a configured identity the existing cases exercise, and none of them failed on Linux. Production code, `tests/helpers/stale-release.ts` and the done task's contract are left alone.

## Risks and open questions

The regression shows only on a host without a derivable identity, so the local `stale` check passes before and after; the proof that it fails on the old behaviour is the Linux run in `oven/bun:1.4.5` (done on a copy of the tracked files: 4 of 27 cases fail without the identity lines, 27 of 27 pass with them) and the required Ariadne Verify job, which re-runs the `stale` check on ubuntu-latest.
