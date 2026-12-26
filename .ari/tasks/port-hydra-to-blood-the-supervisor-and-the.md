---
title: "Port hydra to Blood: the supervisor and the service"
pack: "basic"
priority: "high"
labels: ["blood-port", "hydra"]
scope: ["hydra/**"]
lock:
  - packages/hydra/**
  - packages/core/**
  - workspace.blood
depends: ["port-hydra-to-blood-app-mode-without-gh"]
criteria:
  - id: "AC-1"
    text: "One supervisor per home: the pid file `<home>/supervisor/.pid`, its guards and its failures `SupervisorRunning` and `SupervisorLockContended` are those of TypeScript. A TypeScript supervisor refuses beside a Blood one and the other way round, and a pid file whose process is gone, or is younger than the file, is replaced"
    checks: [supervise]
  - id: "AC-2"
    text: "The restart policy (backoff, window, crash loop, cooldown, healthy time) gives the verdicts and tracks recorded from TypeScript"
    checks: [supervise]
  - id: "AC-3"
    text: "A pass over the same home gives the lines, alerts, starts and stops recorded from TypeScript: a runner that is down is started again, one a stop recorded meanwhile stays stopped, one GitHub shows offline for ten minutes is restarted unless it runs a job, and stale registrations are deleted"
    checks: [supervise, reconcile]
  - id: "AC-4"
    text: "`hydra supervise --home <home>`, as the service calls it, ends on SIGTERM and on SIGINT after the pass it is in, removes its pid file and exits 0. Runners keep running when it ends, and also when it is killed; the next supervisor finds them running"
    checks: [supervise]
  - id: "AC-5"
    text: "The launchd agent, the launchd daemon and the systemd unit are byte for byte what TypeScript writes for the same definition, with the same label, place, log path and environment"
    checks: [service]
  - id: "AC-6"
    text: "Install writes the definition, adopts the runners that run, and loads the service; uninstall unloads and removes it: with the calls of launchctl and systemctl, their order, results and failures (`ServiceToolMissing`, `ServiceCommandFailed`, `SupervisorRunning`) recorded from TypeScript"
    checks: [service]
  - id: "AC-7"
    text: "No test can reach the real launchctl, systemctl or home: every one runs with a PATH and a HOME below its temporary directory, the test helper refuses any other, and a test shows that it does"
    checks: [service]
  - id: "AC-8"
    text: "Several runners can be stopped at once, each with its own 30 seconds, as `hydra stop` does in TypeScript"
    checks: [runner]
  - id: "AC-9"
    text: "Everything ported before still passes"
    checks: [all]
  - id: "AC-10"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
  - id: "AC-11"
    text: "hydra/AGENTS.md describes the supervisor and the service and forbids tests to reach the real service managers; hydra/docs/changes-from-ts.md lists each difference with its reason"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  supervise:
    run: "sh hydra/scripts/test.sh -k supervise:"
    expect: pass
    timeout: 900
  reconcile:
    run: "sh hydra/scripts/test.sh -k reconcile:"
    expect: pass
    timeout: 900
  service:
    run: "sh hydra/scripts/test.sh -k service:"
    expect: pass
    timeout: 900
  runner:
    run: "sh hydra/scripts/test.sh -k runner:"
    expect: pass
    timeout: 900
  all:
    run: sh hydra/scripts/test.sh
    expect: pass
    timeout: 1800
  guides:
    run: "grep -q '## Supervisor and service' hydra/AGENTS.md && grep -q 'launchctl' hydra/AGENTS.md && grep -q '## Supervisor and service' hydra/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The supervisor keeps the runners of a home alive and watches them on GitHub; the service starts it with the machine. Both files of state (`supervisor/.pid`, `supervisor/supervisor.log`) and the generated definitions are shared with the TypeScript Hydra, so they stay as they are.

Alerts are raised here and delivered by the next task; the command line, its flags and its output follow after that. Until then `exec` answers only `supervise --home <home>`, the call the service makes.

Verify with `sh hydra/scripts/test.sh -k supervise:` and `-k service:`. To compare with TypeScript again, run `sh hydra/scripts/record.sh <checkout> -k supervise:`; it starts stand-in runners in a temporary directory and calls no service manager.
