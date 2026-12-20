---
title: "Address review: Deliver each signal to the atlas run child exactly once"
pack: "basic"
priority: "high"
scope: ["packages/atlas/src/commands/run.ts", "packages/atlas/src/commands/run.test.ts", "packages/atlas/docs/reference.md", "packages/atlas/README.md", "packages/atlas/CHANGELOG.md", "CHANGELOG.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "Without a terminal (no TTY on stdin, stdout or stderr and no controlling terminal), 'atlas run' starts the child in its own process group and forwards SIGTERM, SIGHUP, SIGINT, SIGQUIT, SIGUSR1 and SIGUSR2, so a SIGTERM, SIGINT or SIGHUP sent to atlas's whole process group, and one sent to atlas's PID, each reach the child exactly once; atlas returns the child's exit code and the child is gone when atlas exits"
    checks: [signals]
  - id: "AC-2"
    text: "Without a terminal, atlas forwards each signal to the child's whole process group, so a subprocess of a child that does not pass signals on (as 'sh -c \"cmd; :\"') receives a SIGTERM sent to atlas's PID or to atlas's group exactly once and is not left running after atlas exits; a signal that arrives before the child exists, or before the child leads its group, still reaches the child"
    checks: [signals]
  - id: "AC-3"
    text: "With a terminal, either a TTY on stdio or only a controlling terminal behind redirected stdio, the child stays in atlas's foreground process group and a Ctrl-C (SIGINT to the group) reaches it exactly once"
    checks: [signals]
  - id: "AC-4"
    text: "The controlling-terminal probe opens /dev/tty read-only, non-blocking and without acquiring it as a controlling terminal"
    checks: [probe]
  - id: "AC-5"
    text: "The signal tests kill the child and its process group as well as atlas's group when they clean up, so a failing assertion leaves no recorder process running"
    checks: [signals]
  - id: "AC-6"
    text: "The run section of docs/reference.md says when the child gets its own process group, that atlas then forwards to the child's process group so its subprocesses get the signal too, that a terminal user should signal atlas's PID rather than its group, that a SIGINT or SIGQUIT sent to atlas's PID alone is ignored with a terminal, including a background job with redirected stdio, that a group-wide SIGKILL no longer reaches a child started without a terminal, and that such a child has no controlling terminal"
    checks: [docs]
  - id: "AC-7"
    text: "The atlas 0.6 entry in packages/atlas/CHANGELOG.md and the root CHANGELOG.md no longer claim without qualification that Ctrl-C reaches the child once; they say it holds from a terminal"
    checks: [changelog]
  - id: "AC-8"
    text: "Every other atlas behaviour, including the replay of a signal that arrives before the child exists, the child's exit code and the removal of the signal listeners, is unchanged"
    checks: [atlas]
checks:
  signals:
    run: bun test packages/atlas/src/commands/run.test.ts --timeout 60000
    expect: pass
    timeout: 300
  probe:
    run: grep -q "O_NONBLOCK" packages/atlas/src/commands/run.ts && grep -q "O_NOCTTY" packages/atlas/src/commands/run.ts
    expect: pass
    timeout: 30
  docs:
    run: grep -q "own process group" packages/atlas/docs/reference.md && grep -q "child's process group" packages/atlas/docs/reference.md && grep -q "SIGKILL" packages/atlas/docs/reference.md && grep -q "controlling terminal" packages/atlas/docs/reference.md && grep -q "Signal Atlas's PID" packages/atlas/docs/reference.md && grep -q "background job" packages/atlas/docs/reference.md
    expect: pass
    timeout: 30
  changelog:
    run: "! grep -q 'Ctrl-C reaches the child once and$' packages/atlas/CHANGELOG.md CHANGELOG.md && grep -q 'Ctrl-C from a terminal reaches the child once' packages/atlas/CHANGELOG.md && grep -q 'Ctrl-C from a terminal reaches the child once' CHANGELOG.md"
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
Review of "Deliver every atlas run signal to the child exactly once" (b40ba0aa) found that, without a terminal, the child now leads its own session while atlas forwarded with `child.kill(signal)`, which reaches only the child's PID. A signal sent to atlas's group by a supervisor, `timeout`, a CI cancel or `kill -TERM -<pgid>` used to reach the child's whole tree from the kernel; now a child that does not pass signals on, such as `sh -c 'a; b'`, died while its subprocesses kept running as orphans.

Without a terminal atlas now forwards each signal to the child's process group (`process.kill(-pid, signal)`), skipped once the child has exited, and falls back to the child's PID when the group does not exist yet. That delivers once to the child and to every process in its group, as the old group signal did. With a terminal nothing changes: atlas still signals the child's PID. The `/dev/tty` probe opens with `O_RDONLY | O_NONBLOCK | O_NOCTTY` so it cannot block on a modem line or acquire a terminal. The signal tests also kill the child's group on cleanup. The reference spells out the forward-to-group rule and that a SIGINT sent to the PID of a background job with redirected stdio is ignored.

Verify with `bun test packages/atlas/src/commands/run.test.ts --timeout 60000`: the grandchild tests fail on b40ba0aa with an empty grandchild log and a grandchild still running.
