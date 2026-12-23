---
title: "Port atlas run to Blood with signal forwarding and process groups"
pack: "autonomous"
scope:
  - atlas/**
  - .ari/designs/port-atlas-run-to-blood-with-signal-forwarding.md
lock:
  - packages/atlas/**
  - packages/core/**
depends: [port-atlas-to-blood-cli-shell-config-profiles]
criteria:
  - id: "AC-1"
    text: "`atlas run [--profile <names>] [--cwd <dir>] [--] <command...>` joins the derived command line, help and `--help --json` (with `json` false): Atlas reads options only before the command, the first word of the command and everything after it go to the child unchanged (including `--`, `-h`, `--help`, `--json`, `-V`, `--cwd sub`, `-p dev` and `--profile=dev`), and a leading `--` is optional; an unknown option before the command (`--watch`) exits 2 naming it, `--json` exits 2 with a `UsageError` document because the child owns stdout, a missing command exits 2, and a blank `--profile` or `--cwd` or a `--cwd` that is not a directory exits 2; in every one of these cases nothing is spawned; a relative `--cwd` is resolved and `~` expanded, and the child runs in that directory"
    checks: [run-cli]
  - id: "AC-2"
    text: "The child's environment is Atlas's own environment with the resolved profile values on top (defaults first, then `--profile`); a config failure (unknown profile, untrusted config, missing secret, NUL value) exits 1 before anything is spawned and prints no value; `run` returns the child's exit code, or 128 plus the signal number when a signal ended it; a command that is not found exits 127 with `_tag` `AtlasCommandNotFound`, one that is not executable exits 126 with `AtlasCommandNotExecutable`, and any other start failure exits 1 with `AtlasSpawnFailed` and a message that names the program but never an argument's contents; the native binary never reads the caller's `.env` or `.env.local`, so their values reach neither the child nor an `env` secret"
    checks: [run-cli]
  - id: "AC-3"
    text: "Without a terminal (no terminal on stdin, stdout or stderr and no controlling terminal behind them), Atlas starts the child in its own session and process group (so the child cannot open `/dev/tty`), forwards `SIGTERM`, `SIGHUP`, `SIGINT`, `SIGQUIT`, `SIGUSR1` and `SIGUSR2` to the child's PID, and each such signal reaches the child exactly once whether it was sent to Atlas's PID or to Atlas's process group; a reload signal (`SIGHUP` to Atlas's PID) reaches only the child, whose subprocesses keep running; when a signal Atlas forwarded ends the child, Atlas sends that signal to what remains of the child's process group, so a child that does not pass signals on (`sh -c 'cmd; :'`) leaves no subprocess running and its subprocess receives the signal once, while a forwarding wrapper's subprocess also receives it once; a leftover group that no longer exists (`ESRCH`, `EPERM`) is not an error, and any other failure exits 1 with `_tag` `AtlasSignalFailed` naming the group; these tests spawn the real binary in its own session and signal it from the test with real `sh` children"
    checks: [run-signals]
  - id: "AC-4"
    text: "With a terminal, the child stays in Atlas's process group on the controlling terminal; Atlas leaves `SIGINT` and `SIGQUIT` to the terminal's process group and forwards neither, so a Ctrl-C (a `SIGINT` to the group) reaches the child exactly once, also when Atlas's own stdin, stdout and stderr are redirected away from the terminal, in which case the child can still open `/dev/tty`; `SIGTERM`, `SIGHUP`, `SIGUSR1` and `SIGUSR2` sent to Atlas's PID are still forwarded once; these tests run Atlas under a pseudo-terminal made by the system `script` command (BSD on macOS, util-linux on Linux)"
    checks: [run-terminal]
  - id: "AC-5"
    text: "Atlas watches the forwarded signals through `std.sys.Signals` before it spawns, so a signal that arrives before the child exists is delivered once the child does (tested by substituting `std.sys.Signals.Test` with a signal queued before the spawn and a real `sleep` child that ends with 143); the watcher is closed after the child is reaped, which restores Atlas's own signal dispositions, and the spawned child inherits none of the ignored or blocked dispositions the watcher installed, so a child that traps `SIGTERM` or `SIGINT` sees them"
    checks: [run-signals]
  - id: "AC-6"
    text: "`atlas/README.md` documents `run`: option placement, exit codes, the terminal and no-terminal signal behaviour and the process-group cleanup; `atlas/AGENTS.md` describes how the signal and terminal tests spawn Atlas, find its process group and clean up leftovers; the whole suite passes"
    checks: [all]
checks:
  blood:
    run: cd atlas && ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  all:
    run: sh atlas/scripts/test.sh
    expect: pass
    timeout: 1800
  run-cli:
    run: sh atlas/scripts/test.sh -k run:cli
    expect: pass
    timeout: 900
  run-signals:
    run: sh atlas/scripts/test.sh -k run:signal
    expect: pass
    timeout: 900
  run-terminal:
    run: sh atlas/scripts/test.sh -k run:terminal
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
`atlas run` is the part of Atlas whose behaviour the TLA+ work pinned down: it forwards signals once, keeps the child on the controlling terminal when there is one, gives the child its own session and process group when there is none, and signals what the child left behind. This task ports it to the Blood atlas in `atlas/` on top of the core port, with `std.sys.spawn_io` (inherited stdio, `detached` for a new session), `std.sys.Signals` for the watched signals and std's `ProcSys` for the one group signal std's `Process.kill` refuses.

Constraints. Same behaviour as packages/atlas/src/commands/run.ts and the cases in its tests; messages may change. Tests use real child processes (`sh` scripts that record what they receive) and the real binary built by `atlas/scripts/test.sh`, never the network or real user config; each test kills whatever it started even when it fails. Linux and macOS are the only targets; Windows is out of scope.

A reviewer verifies it by running the checks on macOS (the terminal tests need the system `script` command), by comparing the Blood run module with run.ts line by line for the signal sets and the group cleanup, and by running `atlas/.build/atlas run -- sh -c 'trap "echo got" TERM; sleep 30 & wait'` in a terminal and from a pipeline, sending signals to its PID and its process group.
