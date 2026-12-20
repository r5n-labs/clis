---
title: "Deliver every atlas run signal to the child exactly once"
pack: "autonomous"
priority: "high"
scope: ["packages/atlas/src/commands/run.ts", "packages/atlas/src/commands/run.test.ts", "packages/atlas/docs/reference.md", "packages/atlas/README.md", "packages/atlas/CHANGELOG.md", "CHANGELOG.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "Without a terminal (no TTY on stdin, stdout or stderr and no controlling terminal), 'atlas run' starts the child in its own process group and forwards SIGTERM, SIGHUP, SIGINT, SIGQUIT, SIGUSR1 and SIGUSR2, so a SIGTERM, SIGINT or SIGHUP sent to atlas's whole process group, and one sent to atlas's PID, each reach the child exactly once; atlas returns the child's exit code and the child is gone when atlas exits"
    checks: [signals]
  - id: "AC-2"
    text: "With a terminal, either a TTY on stdio or only a controlling terminal behind redirected stdio, the child stays in atlas's foreground process group and a Ctrl-C (SIGINT to the group) reaches it exactly once"
    checks: [signals]
  - id: "AC-3"
    text: "The run section of docs/reference.md says when the child gets its own process group, that a terminal user should signal atlas's PID rather than its group, that a group-wide SIGKILL no longer reaches a child started without a terminal, and that such a child has no controlling terminal"
    checks: [docs]
  - id: "AC-4"
    text: "The atlas 0.6 entry in packages/atlas/CHANGELOG.md and the root CHANGELOG.md no longer claim without qualification that Ctrl-C reaches the child once; they say it holds from a terminal"
    checks: [changelog]
  - id: "AC-5"
    text: "Every other atlas behaviour, including the replay of a signal that arrives before the child exists, the child's exit code and the removal of the signal listeners, is unchanged"
    checks: [atlas]
checks:
  signals:
    run: bun test packages/atlas/src/commands/run.test.ts --timeout 60000
    expect: pass
    timeout: 300
  docs:
    run: grep -q "own process group" packages/atlas/docs/reference.md && grep -q "SIGKILL" packages/atlas/docs/reference.md && grep -q "controlling terminal" packages/atlas/docs/reference.md && grep -q "Signal Atlas's PID" packages/atlas/docs/reference.md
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
`atlas run` spawned the child in its own process group while its listeners forwarded every handled signal to the child. A signal sent to the whole group, as `timeout`, a supervisor's `kill -TERM -<pgid>` or a shell's `kill %1` does, reached the child directly and again through atlas's forwarding, so the child saw SIGTERM, SIGHUP and, without a terminal, SIGINT twice. TLA+ model checking of the run lifecycle found it and a reproduction confirmed it; the 0.6 changelog promised that Ctrl-C reaches the child once, which held only with a terminal.

Without a terminal the child now starts in a new session (Bun's `detached`), outside atlas's group, and atlas forwards every signal it handles, so each signal reaches the child once whether atlas's PID or its group is signalled. With a terminal the child stays in the foreground group because job control and Ctrl-C need it; there atlas still leaves SIGINT and SIGQUIT to the terminal, and the reference tells users to signal atlas's PID rather than its group. A controlling terminal behind redirected stdio counts as a terminal, so Ctrl-Z still stops the whole job and the child can still open `/dev/tty`.

Verify with `bun test packages/atlas/src/commands/run.test.ts --timeout 60000`: the group-signal tests and the redirected-stdio test fail on the previous code with the signal logged twice.
