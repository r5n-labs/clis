---
title: "Address review: Deliver each signal to the atlas run child exactly once"
pack: "basic"
priority: "high"
scope: ["packages/atlas/src/commands/run.ts", "packages/atlas/src/commands/run.test.ts", "packages/atlas/docs/reference.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "Without a terminal (no TTY on stdin, stdout or stderr and no controlling terminal), 'atlas run' starts the child in its own process group and forwards SIGTERM, SIGHUP, SIGINT, SIGQUIT, SIGUSR1 and SIGUSR2 to the child's PID, so a SIGTERM, SIGINT or SIGHUP sent to atlas's whole process group, and one sent to atlas's PID, each reach the child exactly once; atlas returns the child's exit code and the child is gone when atlas exits"
    checks: [signals]
  - id: "AC-2"
    text: "Without a terminal, a SIGTERM sent to atlas's PID reaches the subprocess of a child that passes it on (a forwarding wrapper such as npm run) exactly once, and a SIGHUP sent to atlas's PID reaches only the child, so a subprocess of the child that does not handle it keeps running"
    checks: [signals]
  - id: "AC-3"
    text: "Without a terminal, when a signal that atlas forwarded ends the child, atlas sends that signal to what remains of the child's process group, so a subprocess of a child that does not pass signals on (as 'sh -c \"cmd; :\"') receives a SIGTERM sent to atlas's PID or to atlas's group exactly once and is not left running; a missing group is ignored and any other failure is reported with the _tag AtlasSignalFailed"
    checks: [signals]
  - id: "AC-4"
    text: "With a terminal, either a TTY on stdio or only a controlling terminal behind redirected stdio, the child stays in atlas's foreground process group and a Ctrl-C (SIGINT to the group) reaches it exactly once"
    checks: [signals]
  - id: "AC-5"
    text: "A signal that arrives before the child exists is replayed to the child once it is spawned, in every environment the tests run in"
    checks: [signals]
  - id: "AC-6"
    text: "The run section of docs/reference.md says that without a terminal atlas signals the child's PID, that a forwarding wrapper's subprocess gets the signal once and a reload signal reaches only the child, that atlas signals the child's process group once a forwarded signal has ended the child, that a terminal user should signal atlas's PID rather than its group, that a group-wide SIGKILL no longer reaches a child started without a terminal, and that such a child has no controlling terminal"
    checks: [docs]
  - id: "AC-7"
    text: "Every other atlas behaviour, including the child's exit code, the controlling-terminal probe and the removal of the signal listeners, is unchanged"
    checks: [atlas]
checks:
  signals:
    run: bun test packages/atlas/src/commands/run.test.ts --timeout 60000
    expect: pass
    timeout: 300
  docs:
    run: grep -q "own process group" packages/atlas/docs/reference.md && grep -q "child's process group" packages/atlas/docs/reference.md && grep -q "child's PID" packages/atlas/docs/reference.md && grep -q "npm run" packages/atlas/docs/reference.md && grep -q "SIGKILL" packages/atlas/docs/reference.md && grep -q "controlling terminal" packages/atlas/docs/reference.md && grep -q "Signal Atlas's PID" packages/atlas/docs/reference.md
    expect: pass
    timeout: 30
  atlas:
    run: bun test packages/atlas --timeout 60000
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check packages/atlas
  - bun run lint:size
budget:
  attempts: 3
---
The second review of the run signal fix found that forwarding every signal to the child's process group (e3714526) over-delivers signals sent to atlas's PID without a terminal. A forwarding wrapper such as `npm run` passes the SIGTERM on to the app, which then got it twice, once from atlas's group kill and once from the wrapper; this hits `docker stop` and Kubernetes with atlas as PID 1. A SIGHUP, SIGUSR1 or SIGUSR2 reload sent to atlas's PID also killed the child's subprocesses that do not handle it.

Without siginfo atlas cannot tell a PID send from a group send, so it now forwards every signal to the child's PID, as develop did, which is what a signal sent to the child alone would do. The orphan case the first review raised is kept closed differently: when a signal atlas forwarded ends the child, atlas sends that signal to what remains of the child's process group, so a child that does not pass signals on, such as `sh -c 'build; test'`, no longer leaves its subprocesses running. A missing group (`ESRCH`) is ignored; any other failure is an `Exit` with `_tag` `AtlasSignalFailed`. The early-signal fallback to the PID is gone, so the in-process replay test no longer depends on the test runner's terminal.

Verify with `bun test packages/atlas/src/commands/run.test.ts --timeout 60000`: the forwarding-wrapper and reload tests fail on e3714526, and the non-forwarding shell tests fail on b40ba0aa.
