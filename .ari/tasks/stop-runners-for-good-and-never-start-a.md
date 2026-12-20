---
title: "Stop runners for good and never start a second listener"
pack: "autonomous"
priority: "high"
scope:
  - packages/hydra/src/providers/runner-process.ts
  - packages/hydra/src/providers/processes.ts
  - packages/hydra/src/providers/runner-lock.ts
  - packages/hydra/src/providers/types.ts
  - packages/hydra/src/providers/index.ts
  - packages/hydra/src/providers/GitHubRunnerProvider.ts
  - packages/hydra/src/commands/stop.ts
  - packages/hydra/src/commands/start.ts
  - packages/hydra/src/commands/remove.ts
  - packages/hydra/src/commands/profile/index.ts
  - packages/hydra/src/supervisor/**
  - packages/hydra/tests/runner-races.test.ts
  - packages/hydra/tests/supervisor-tick.test.ts
  - packages/hydra/tests/supervise.test.ts
  - packages/hydra/tests/runner-processes.test.ts
  - packages/hydra/docs/**
  - packages/hydra/README.md
  - packages/hydra/AGENTS.md
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "hydra stop records desired: stopped before it signals any runner, and hydra remove and hydra profile --remove record it before they stop a runner; with a supervisor running at a one-second interval, hydra stop --concurrency 1 of four runners whose listeners take 1.5 seconds to exit exits 0 and no Runner.Listener of those runners is alive three seconds later"
    checks: [races]
  - id: "AC-2"
    text: "The supervisor's restart and its offline recovery read the runner's record from config.json again inside the runner's lock, just before they start it, and leave a runner that is now recorded as stopped alone, without an alert or a restart in the report"
    checks: [tick]
  - id: "AC-3"
    text: "start and the supervisor hold a per-runner lock (.hydra.lock in the runner directory, broken when its holder has exited) from reading .pid to writing it, so two hydra start at once launch one listener; a Runner.Listener running from the directory without a .pid naming it is adopted by hydra start, which records its process group instead of launching another, and listeners in more than one process group make start fail with RunnerUntracked"
    checks: [races]
  - id: "AC-4"
    text: "hydra stop signals the process group its .pid names and the group of every Runner.Listener and Runner.Worker running from the runner's directory, tracked or not, so it never reports a runner not running and exits 0 while such a process runs; it deletes .pid only if, inside the lock, the file still names the pid it read"
    checks: [races]
  - id: "AC-5"
    text: "The supervisor's pid file is created exclusively; a file naming an exited process is replaced, a file naming another live supervisor makes the newcomer exit 1 with SupervisorRunning, and a supervisor deletes the file on exit only if it still names its own pid"
    checks: [races, supervise]
  - id: "AC-6"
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
TLA+ model checking of the runner lifecycle (start, stop, the supervisor and killed processes) found two defects that also reproduce against the real CLI, plus a race in the supervisor's own pid file.

- **A stop undone by the supervisor.** `hydra stop` wrote `desired: "stopped"` only after every runner in the batch had exited, up to 30 seconds each, and the supervisor acted on the config it read at the start of its pass. A pass in between started a runner that `stop` had just stopped, and `stop` still exited 0. `remove` never wrote `desired` at all.
- **A second, untracked listener.** Nothing guarded the read of `.pid`, the spawn and the write of `.pid`, so `hydra start` and a supervisor restart could each launch `run.sh` for one runner. A `start` killed between spawn and write left a listener without a `.pid`, and `stop` then reported the runner "not running" with exit 0 while that listener kept taking jobs.
- **Two supervisors.** `supervisor/.pid` was checked and then written, so two supervisors started at once could both run, and a supervisor deleted the file on exit even when it named another one.

The fix records `stopped` before signalling, adds a per-runner lock around every read-then-write of `.pid`, re-reads `desired` inside that lock before the supervisor starts a runner, adopts or refuses untracked listeners, signals every listener group on stop, and creates the supervisor's pid file exclusively. A reviewer can run the checks: `runner-races.test.ts` fails six of its tests on the previous code.
