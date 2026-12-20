---
title: "Address review: Create runner directories exclusively when provisioning"
pack: "basic"
priority: "high"
scope: ["packages/hydra/src/commands/provision.ts", "packages/hydra/src/providers/GitHubRunnerProvider.ts", "packages/hydra/src/providers/types.ts", "packages/hydra/tests/provision-race.test.ts"]
lock:
  - packages/hydra/tests/runner-lifecycle.test.ts
  - packages/hydra/tests/runner-safety.test.ts
  - packages/hydra/tests/fleet-batch.test.ts
  - packages/hydra/tests/update-rolling.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "A callback that throws from onDirectoryCreated cannot leave a claimed directory behind: GitHubRunnerProvider.create removes the directory it claimed, which holds no .runner, and rethrows the callback's error"
    checks: [reports]
  - id: "AC-2"
    text: "create tells its caller through onDirectoryRemoved, once, when it removes a directory it created, and never when it keeps the directory or refuses; start --create records a runner only while the directory it claimed still stands, so a .runner that another invocation wrote into a fresh directory after this invocation removed its own is not recorded by this invocation"
    checks: [reports, command]
  - id: "AC-3"
    text: "The two-invocation start --create test holds both processes after their existence check and before either creates the directory, so on the previous code both pass the check and the loser fails with the raw EEXIST instead of RunnerDirectoryExists; with exclusive claiming exactly one process registers and records the runner, and the loser reports the typed refusal"
    checks: [command, exclusive]
  - id: "AC-4"
    text: "Creating, updating and starting runners behave as before"
    checks: [unchanged]
checks:
  exclusive:
    run: bun test packages/hydra/tests/provision-race.test.ts -t "claims the runner directory exclusively" --timeout 60000
    expect: pass
    timeout: 300
  reports:
    run: bun test packages/hydra/tests/provision-race.test.ts -t "reports the directory it created" --timeout 60000
    expect: pass
    timeout: 300
  command:
    run: bun test packages/hydra/tests/provision-race.test.ts -t "start --create" --timeout 60000
    expect: pass
    timeout: 300
  unchanged:
    run: bun test packages/hydra/tests/runner-lifecycle.test.ts packages/hydra/tests/runner-safety.test.ts packages/hydra/tests/fleet-batch.test.ts packages/hydra/tests/update-rolling.test.ts --timeout 60000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check packages/hydra
  - bun run lint:size
budget:
  attempts: 3
---
Review of the commit "claim runner directories exclusively when provisioning" approved it (findings V4 and V5 closed) and left three minor issues. This task fixes them.

- **The command-level race test does not tell old code from new.** "registers one runner and records it when two invocations pick the same id" passed on the previous source because the second process usually reaches the old `existsSync` check after the first has created the directory. Only the provider-level race test, which holds the registration token, pinned V4. A preload now wraps `setupRunnerDir`, which both versions call after their existence check or claim, and holds each process there until both have arrived or the other process has finished. On the old code both processes have then passed `existsSync` before either creates the directory, so the loser dies on a raw `EEXIST` from `link()`. On the new code only the winner reaches `setupRunnerDir` and the loser's finish releases it.
- **The creation callback ran outside the `try`.** `options.onDirectoryCreated?.(runnerDir)` sat between the claim and the `try`, so a callback that threw would leave the claimed directory behind, and later creates would refuse it with `RunnerDirectoryExists`. The callback now runs inside the `try`, so the existing cleanup removes the directory, which holds no `.runner`.
- **The record decision was "this invocation created a directory at some point", not "its own directory stands".** If an invocation claimed a directory, failed and removed it, and another invocation then claimed and registered into a fresh directory before the first one's `finally` ran, the first would record the other's runner. The record is real and `recordRunner` replaces by profile and id, so this was harmless, but the condition did not match the model. `CreateOptions` gains `onDirectoryRemoved`, which `create` calls after it removes the directory it created, and `register` clears its `created` flag in it, so only an invocation whose own directory still stands records.

Constraints: `types.ts` changes by one optional field on `CreateOptions` so the merge with the runner-lifecycle branch stays small. `runner-records.ts`, the process and supervisor modules and the lifecycle commands are untouched, and the existing lifecycle, safety, fleet-batch and update-rolling tests are locked.

To verify: run the four checks, then `bun check`, `bun biome check packages/hydra` and `bun run lint:size`. Check the new and changed tests against the previous provision.ts, GitHubRunnerProvider.ts and types.ts, and confirm they fail there.
