# Claim runner directories exclusively during provisioning

## Problem

`hydra start --create` picks the free runner ids from the records in `config.json` without a lock (`freeIds` in `src/commands/provision.ts`). Two invocations on one home, for example two terminals or a retry racing a slow first run, therefore pick the same id. The code that follows is not safe for that.

- **Check and create are separate steps.** `GitHubRunnerProvider.create` tests `existsSync(runnerDir)`, then `setupRunnerDir` runs `mkdir(recursive)` and hard-links `bin`. Both invocations can pass the check.
- **The loser cleans up the winner's directory.** The invocation whose `link()` fails with `EEXIST` runs its catch block, finds no `.runner` yet and removes the whole directory with `rm -rf`. The other invocation is still setting up or waiting for its registration token.
  - With two providers on one id and the real filesystem, one `create` can report success while the directory holds `.runner`, `config.sh`, `run.sh`, `.env` and `hydra-hooks` but neither `bin` nor `externals`. The runner is registered with GitHub and cannot start.
  - When the winner is slower it registers the name with GitHub and then cannot write `.runner` into the removed directory. That leaves a registration with no directory and no record, and every later `config.sh` fails because the name is taken. The TLA+ model `provision.tla.ts` found this (V4).
- **The loser's error is not typed.** The raw `EEXIST` from `link()` is not an `Exit`, so `runnerFailure` rethrows it and the command ends with an untyped crash instead of a reported failure.
- **The record decision is made from a stale observation.** `register` computes `directoryExisted = existsSync(directory)` before calling `create` and records the runner afterwards only when it was `false`. If it saw another invocation's half-built directory, that invocation can remove the directory after a failed token fetch, this invocation's own check inside `create` then finds nothing, registers the runner, and never records it. A registered runner has no record (V5).

## Context

- `RunnerProvider.create(ids)` (`src/providers/types.ts`) is called with one id at a time by `provisionRunners`. `GitHubRunnerProvider` is its only implementation, and the supervisor and update tests use fakes that do not call `create`.
- `setupRunnerDir` is shared with `update`, which first checks `provisioningProblem` and then rebuilds the binaries inside a directory that already exists. Only `create` may demand a fresh directory.
- `hardLinkDir` already creates `bin` with a recursive `mkdir`, so `setupRunnerDir` does not need the runner directory's own `mkdir` to build `bin`.
- `recordRunner` (`src/runner-records.ts`) is atomic under the config lock and replaces a record with the same profile and id. Another unit owns that file; this change does not touch it.
- `runnerFailure` turns an `Exit` into a reported failure and rethrows anything else, so the refusal must be an `Exit` with a tag.
- The model `provision-fixed.tla.ts` passes with this shape: an exclusive create that refuses on `EEXIST`, a cleanup that removes only a directory the same invocation created, and a record decision made from what the invocation itself created.
- Knowledge consulted:
  - no-source-or-test-file-may: the new tests go in a file of their own, well under 1000 lines.
  - the-design-gate-checks-structure-only: the review agent and the tests carry the weight here, not the gate.

## Options

1. **Lock around provisioning.** A lock file per profile held by `start --create`. It serialises the two invocations, but it adds a stale-lock protocol to a command that already has two (the config lock and the supervisor lock), and a crashed invocation would block the next. It also leaves the check-then-create gap for other callers of `create`.
2. **Re-read the records under the config lock before each id.** It narrows the window for the same id but cannot close it: the records change only after the registration, which is the slow step.
3. **Exclusive directory claim, ownership-based cleanup and a creation report (chosen).**
   - It uses the one atomic operation the filesystem gives, a non-recursive `mkdir`, as the claim, and needs no lock or protocol.
   - Whoever creates the directory owns it. Only the owner removes it and only the owner may record it.
   - It matches the fixed model.

## Decision

Option 3.

**`GitHubRunnerProvider.create(ids, options?)`:**
- For each id it first makes the profile's runners directory with a recursive `mkdir`, then claims the runner directory with a non-recursive `mkdir`. `EEXIST` becomes `new Exit("Runner directory already exists: <dir>", "Remove or recover this runner before creating it again", undefined, { tag: "RunnerDirectoryExists", cause })`. Any other error is rethrown as before. The earlier `existsSync` check goes, because the `mkdir` replaces it. The id is validated by `runnerDirectory(id)` before anything is made, as before.
- Right after the claim succeeds it calls `options.onDirectoryCreated?.(runnerDir)`, then runs the existing setup and registration inside the existing `try`. The catch keeps its rule, remove the directory unless it holds `.runner`, which now runs only for a directory this call created, so a refusal can never remove anything.
- `setupRunnerDir` stops creating the runner directory itself. `update` already has one, and `hardLinkDir` creates `bin` with a recursive `mkdir`, so `update` behaves as before.

**`RunnerProvider.create(ids, options?)`** in `types.ts` gains `CreateOptions = { onDirectoryCreated?: (directory: string) => void }`. The parameter is optional, so other callers and fakes are unchanged, and it is the only change to that file.

**`provision.ts` `register`:** it drops the `directoryExisted` check. A local `created` flag is set by `onDirectoryCreated`. The `finally` block records the runner, with the agent id read from `.runner`, when `created` is true and the directory holds `.runner`. That covers success and a failure after config.sh wrote `.runner` (the existing partial-registration case that `remove` can recover).

**Tests**, in the new `tests/provision-race.test.ts`:
- Provider level, with the real filesystem and the fake GitHub: two concurrent `create` calls for one id, with the registration-token route held back by a gate. Exactly one is refused with `RunnerDirectoryExists` before the gate opens. After the gate opens the winner's directory holds `bin/Runner.Listener`, `externals`, `.runner` and `config.sh`. The old code leaves the winner without `bin` and `externals`, because the loser's cleanup removed them.
- Provider level, creation report: a successful `create` and a `create` that fails at the registration token each report the directory once, the failed one removes it, and a `create` refused because the directory exists, or because the id leaves the runners directory, reports nothing. The refusal for an existing directory also leaves that directory and its marker file in place.
- Command level, V4: two `start --create --count 1` processes started together with a `config.sh` that waits for a release file. After the release, one exits 0 and the other 1, exactly one registration was made, the record exists once, and the directory is complete.
- Command level, V5: a half-built directory is present when `start --create` starts, and a preloaded wrapper around `create` removes it just before the provider checks, which is what another invocation's cleanup does between the two observations. The old code registered the runner and wrote no record; the new code claims the fresh directory and records it. A separate case keeps a half-built directory in place and expects `start --create` to refuse it, keep every file and write no record.

## Acceptance criteria

- AC-1: `GitHubRunnerProvider.create` claims a runner directory with an exclusive, non-recursive `mkdir`. When two creates of one id run at once, exactly one succeeds and the other is refused with the `RunnerDirectoryExists` tag. The refused one neither removes nor changes the winner's directory: `bin`, `externals`, `.runner` and `config.sh` stay in place.
- AC-2: `create` removes a directory it could not register only when it created that directory, and tells its caller through `onDirectoryCreated` when, and only when, it created one. A refusal and a failure before the claim report nothing.
- AC-3: `start --create` records a runner exactly when its own invocation created the directory and the directory holds `.runner`. Two simultaneous invocations leave every registration with a record and a directory, a runner registered after another invocation removed the half-built directory this one first saw is still recorded, and a half-built directory of another invocation is neither removed nor recorded.
- AC-4: Creating, updating and starting runners behave as before.

## Scope

`src/commands/provision.ts`, the create and `setupRunnerDir` path of `src/providers/GitHubRunnerProvider.ts`, the optional parameter in `src/providers/types.ts`, and the new `tests/provision-race.test.ts`. `runner-records.ts`, the process and supervisor modules and the lifecycle commands are left alone, and the existing `runner-lifecycle`, `runner-safety`, `fleet-batch` and `update-rolling` tests are locked.

## Risks and open questions

- **The second invocation now fails instead of choosing the next id.** Two simultaneous `start --create` runs that pick the same id end with one `RunnerDirectoryExists` failure and the second one's `--count` is not met. The old code also refused (or crashed), and the retry picks the next free id from the records, so this is a clear failure and not a silent one. Letting the loser retry with the next id is a separate change.
- **A crash after the claim.** An invocation killed between the `mkdir` and the registration leaves a half-built directory that the next `start --create` refuses until it is removed by hand, as an existing directory is today. The claim does not make that window worse.
- **The race test is timing-based.** Both creates start in one tick, so both reach their first filesystem call before either finishes it. It fails on the old code in every run observed, and on the new code it is deterministic, because the exclusive `mkdir` admits one caller whatever the order.
- **Other `mkdir` failures** such as `EACCES` still propagate as plain errors, as before.
