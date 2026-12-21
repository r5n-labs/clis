---
title: "Close the remaining TLA finding gaps"
pack: "autonomous"
priority: "high"
scope: ["packages/hydra/src/providers/runner-lock.ts", "packages/hydra/src/supervisor/lock.ts", "packages/hydra/tests/runner-lock.test.ts", "packages/hydra/tests/runner-races.test.ts", "packages/hydra/tests/helpers/breaker.ts", "packages/hydra/tests/fixtures/**", "packages/hydra/docs/reference.md", "packages/hydra/AGENTS.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "A runner lock left by a process that died, together with a takeover guard left by a breaker that died while breaking it, never lets two live contenders hold the runner lock at once: the interleaving that let two holders in on the previous code (a waiter removing a guard and then a lock it had judged abandoned earlier, by path) keeps one holder at a time"
    checks: [regression]
  - id: "AC-2"
    text: "A breaker removes a runner lock only while it holds the takeover guard of that exact lock file (same inode, modification time and content), and only after it has read the file again under the guard; a guard whose holder has exited is passed by taking the next guard of that lock, never removed while another process may hold it, and a guard never expires by age while its holder lives, so a waiter gives up with RunnerLocked at its deadline while a live breaker keeps the guard"
    checks: [regression, races]
  - id: "AC-3"
    text: "The supervisor's pid file is broken with the same protocol: a pid file and a takeover guard left by supervisors that died do not keep the next supervisor out and leave nothing behind, and supervisors started at once still leave exactly one running"
    checks: [races]
  - id: "AC-4"
    text: "Start, stop, status and the supervisor otherwise behave as before: the existing runner, supervisor and regression tests pass"
    checks: [unchanged]
checks:
  regression:
    run: bun test packages/hydra/tests/runner-lock.test.ts --timeout 60000
    expect: pass
    timeout: 300
  races:
    run: bun test packages/hydra/tests/runner-races.test.ts --timeout 90000
    expect: pass
    timeout: 600
  unchanged:
    run: bun test packages/hydra/tests/supervise.test.ts packages/hydra/tests/supervisor-tick.test.ts packages/hydra/tests/runner-processes.test.ts packages/hydra/tests/start-stop-regressions.test.ts packages/hydra/tests/runner-lifecycle.test.ts --timeout 60000
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check packages/hydra
  - bun run lint:size
budget:
  attempts: 3
---
The completeness audit of the TLA findings found that hydra's runner lock (`withRunnerLock`) and the supervisor's pid file still break an abandoned lock by deciding on what they read and then unlinking by path. The break guard `.hydra.lock.break` was removed unconditionally in a `finally`, a waiter removed a guard it had judged dead after another breaker had replaced it, and a guard expired after ten seconds while its holder was still alive. After two crashes (a holder killed holding `.hydra.lock`, a breaker killed holding its guard) two live contenders both entered `withRunnerLock`; the model `hydra-runner-lock-after-2-crashes` shows it in 27 steps and a test that only delays fs calls reproduces it.

The fix keys the takeover guard to the identity of the lock file judged abandoned (inode, modification time and content), steps past a dead guard to the next generation instead of removing it, re-reads the lock under the guard before removing it, and drops the age expiry. The supervisor's pid file uses the same break with its own liveness rule. A reviewer can run the regression test against the previous `runner-lock.ts` to see it fail with two holders.

The other gaps of the audit (the ariadne, core, atlas, argus, sisyphus and hydra provision units) wait for a person to trust the `.ari` configuration and move their task bases; they stay in their own worktrees and tasks.
