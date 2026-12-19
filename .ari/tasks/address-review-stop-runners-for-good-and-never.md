---
title: "Address review: Stop runners for good and never start a second listener"
pack: "basic"
priority: "high"
scope:
  - packages/hydra/src/providers/runner-process.ts
  - packages/hydra/src/providers/processes.ts
  - packages/hydra/src/providers/runner-lock.ts
  - packages/hydra/src/supervisor/**
  - packages/hydra/tests/runner-races.test.ts
  - packages/hydra/tests/runner-processes.test.ts
  - packages/hydra/docs/**
  - packages/hydra/AGENTS.md
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "hydra start launches run.sh by its absolute path, and start and stop count a run.sh running from the runner's directory as one of its processes: a start that finds no .pid while that run.sh has not started its listener yet adopts its process group instead of launching a second run.sh, and a stop in that window stops it instead of reporting the runner not running"
    checks: [races]
  - id: "AC-2"
    text: "hydra stop sends SIGTERM to a process group it found with ps only as a group; when the group has gone it does not fall back to signalling the group id as a single process, which may name an unrelated process by then"
    checks: [races]
  - id: "AC-3"
    text: "A waiter for a runner lock whose holder has exited sleeps between attempts and gives up with RunnerLocked at its deadline while another breaker holds the break guard; a break guard whose holder has exited is removed at once, so neither a runner lock nor the supervisor's pid file waits for it to age"
    checks: [races]
  - id: "AC-4"
    text: "The regression test for two supervisors started at once releases eight supervisors from one ps listing at the same moment, so it fails on the previous check-then-write pid file in nearly every run"
    checks: [races]
  - id: "AC-5"
    text: "Start, stop, status, update, remove and the supervisor otherwise behave as before: the existing runner, regression and supervisor tests pass unchanged"
    checks: [unchanged, supervise, tick]
checks:
  races:
    run: bun test packages/hydra/tests/runner-races.test.ts --timeout 90000
    expect: pass
    timeout: 600
  tick:
    run: bun test packages/hydra/tests/supervisor-tick.test.ts --timeout 30000
    expect: pass
    timeout: 300
  supervise:
    run: bun test packages/hydra/tests/supervise.test.ts --timeout 60000
    expect: pass
    timeout: 300
  unchanged:
    run: bun test packages/hydra/tests/runner-processes.test.ts packages/hydra/tests/start-stop-regressions.test.ts packages/hydra/tests/runner-lifecycle.test.ts packages/hydra/tests/runner-safety.test.ts packages/hydra/tests/update-rolling.test.ts packages/hydra/tests/profile-command.test.ts packages/hydra/tests/docs-links.test.ts --timeout 60000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check packages/hydra
  - bun run lint:size
budget:
  attempts: 3
---
The review of "Stop runners for good and never start a second listener" approved its three findings and raised four minor issues, all fixed here.

- **A second run.sh after a crash.** Hydra launched `bash ./run.sh`, which `ps` cannot attribute to a runner until it execs `bin/Runner.Listener`. A `start` killed between the spawn and the `.pid` write left a `run.sh` that the next `start` (or the supervisor) could not see, so it launched a second one, and `stop` reported the runner not running. Hydra now launches `run.sh` by its absolute path and counts such a process, like a listener, in adoption, in the groups `stop` signals and in the wait for exit.
- **A signal to a recycled pid.** `stop` fell back to `kill(pid)` when `kill(-pgid)` found no group, also for group ids it took from `ps`. It now signals those only as groups; the fallback stays for the `.pid` that was just proven alive.
- **A busy-waiting lock.** A waiter whose lock holder had exited, while another breaker held the `.break` guard, retried without sleeping or checking its deadline, for up to ten seconds when the breaker had been killed. It now sleeps and honours the deadline, and a guard whose holder has exited is removed at once, which also stops a killed breaker from keeping a new supervisor out with `SupervisorLockContended`.
- **A weak supervisor race test.** The two-supervisor test failed on the old check-then-write code about two runs in eight. Eight supervisors now block on a FIFO after listing processes and are released together, which fails the old code in nine runs out of ten.

A reviewer can run the checks; the new tests in `runner-races.test.ts` fail on the previous commit (the run.sh, signal and lock tests deterministically).
