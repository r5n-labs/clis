---
title: "Claim runner directories exclusively during provisioning"
pack: "autonomous"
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
    text: "GitHubRunnerProvider.create claims a runner directory with an exclusive, non-recursive mkdir, so when two creates of one id run at once exactly one succeeds, the other is refused with the RunnerDirectoryExists tag, and the refused one neither removes nor changes the winner's directory (bin, externals, .runner and config.sh stay in place)"
    checks: [exclusive]
  - id: "AC-2"
    text: "create removes a directory it could not register only when it created that directory, and tells its caller through onDirectoryCreated when, and only when, it created one; a refusal and a failure before the claim report nothing"
    checks: [reports]
  - id: "AC-3"
    text: "start --create records a runner exactly when its own invocation created the directory and the directory holds .runner: two simultaneous invocations leave every registration with a record and a directory, a runner registered after another invocation removed the half-built directory this one first saw is still recorded, and a half-built directory of another invocation is neither removed nor recorded"
    checks: [command]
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
`hydra start --create` computes the free runner ids from the records without a lock, so two invocations on one home can pick the same id. `GitHubRunnerProvider.create` then checked `existsSync` and created the directory in two separate steps, and `provision.ts` decided whether to record the runner from a third, earlier `existsSync`.

TLA+ model checking of the provisioning flow (`provision.tla.ts`) found two counterexamples.

- **Both pass the check (V4).** One invocation sets the directory up, the other fails on its hard links, and its cleanup removes the directory that the first is still using. The first then registers the runner with GitHub but cannot write `.runner`, so a registration exists with no directory and no record. When the first does finish, its directory has lost `bin` and `externals`.
- **The record decision goes stale (V5).** The invocation that saw the other's half-built directory believes it did not create one. The other removes it after a failed token fetch, the first invocation registers into a fresh directory, and nothing records the runner.

The directory is now claimed with an exclusive `mkdir`, only the invocation that created it may remove it, and `create` tells the caller when it created the directory so that `provision.ts` records on that report. The proposed model `provision-fixed.tla.ts` passes.

To verify: run the four checks, then `bun check`, `bun biome check packages/hydra` and `bun run lint:size`. Each new test fails on the previous code except the two that keep behaviour unchanged: the command refusing a half-built directory, and the refusal of an id that leaves the runners directory.
