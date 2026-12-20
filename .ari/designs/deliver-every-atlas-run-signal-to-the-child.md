# Deliver every atlas run signal to the child exactly once

## Problem

`atlas run` registers listeners for SIGTERM, SIGHUP, SIGUSR1, SIGUSR2, SIGINT and SIGQUIT, then spawns the child in atlas's own process group, and each listener forwards its signal to the child. A signal sent to the whole process group therefore reaches the child twice: once from the kernel, because the child is a member of the group, and once from atlas's forwarding. Without a terminal this happens for every forwarded signal; with a terminal atlas already leaves SIGINT and SIGQUIT to the terminal, but SIGTERM and SIGHUP still arrive twice.

Group signals are common: `timeout -s TERM 10 atlas run -- server` signals its own group, supervisors and container runtimes use `kill -TERM -<pgid>`, and a shell's `kill %1` signals the job's group. A child whose first SIGTERM starts a graceful shutdown and whose second forces an immediate exit (many servers and test runners) skips its shutdown. TLA+ model checking of the run lifecycle found the duplicate and a reproduction confirmed it: TERM, INT and HUP to the group without a terminal, and TERM and HUP with one, each arrived twice, and `timeout -s TERM 1.5 atlas run -- <child>` made the child see SIGTERM twice. The 0.6 changelog entry says "Ctrl-C reaches the child once", which held only with a terminal.

## Context

- `packages/atlas/src/commands/run.ts` `runChild` registers the listeners before the spawn, replays into the child a signal that arrived before it existed (`early`), awaits `child.exited` and removes the listeners in `finally`. A previous fix (cd28741) moved the registration before the spawn so that a signal in that window does not kill atlas and orphan the child; that ordering stays.
- `isAttachedToTerminal()` treats a TTY on stdin, stdout or stderr as a terminal. With a terminal, SIGINT and SIGQUIT are not forwarded because Ctrl-C and Ctrl-\ go to the foreground process group, which contains the child.
- Bun's `spawn({ detached: true })` calls `setsid()` on POSIX: the child becomes the leader of a new session and process group, so group signals aimed at atlas's group no longer reach it, and it loses atlas's controlling terminal. On Windows it sets `UV_PROCESS_DETACHED`, which also detaches the child from the console; POSIX process groups do not exist there.
- `run.test.ts` already pins forwarding of a signal sent to atlas's PID without a terminal, the terminal Ctrl-C case through `Bun.Terminal`, and the `early` replay through a synchronous `process.emit`.
- `CHANGELOG.md` files are written by sisyphus at release: `ChangelogGenerator` prepends the new release and keeps the rest of the file as it is, so a corrected sentence in a released entry survives later releases. The same 0.6 sentence was copied into the changelog of every package released together with it; this task owns only atlas's changelog and the root one.
- `AGENTS.md` (root): commands never call `process.exit`; tests spawn the CLI at the public boundary; regression tests must fail on the old behaviour.
- Committed knowledge consulted:
  - ari-cannot-tell-who-sent-a: a JS signal listener cannot see who sent a signal, so atlas cannot tell a group signal from a PID signal (rules out option 3).
  - bun-does-not-order-the-exit: Bun does not order a group-killed child's exit against the parent's handler; the chosen design takes the child out of the group without a terminal, so atlas never races a kernel copy against its own forward there.

## Options

1. **Own process group without a terminal, forward everything (chosen).** Without a terminal spawn the child detached and forward all six signals, so whichever of atlas's PID or its group is signalled, the child gets exactly one copy, from atlas. With a terminal keep today's behaviour: the child stays in the foreground group for job control and Ctrl-C, SIGINT and SIGQUIT are left to the terminal, and the reference tells users to signal atlas's PID rather than its group. Cost: a group-wide SIGKILL (or any signal atlas does not handle) no longer reaches a child started without a terminal, and that child has no controlling terminal, so it cannot open `/dev/tty`.
2. **Stop forwarding and rely on the group.** The child would get one copy of group signals, but `kill <atlas pid>`, which is what most supervisors that track a PID do, would never reach it, and atlas would wait for a child that never stops. Rejected: it breaks the common case to fix the group case.
3. **Detect the sender and forward only signals aimed at atlas alone.** POSIX passes the sender in `siginfo`, but neither Bun nor Node expose it to a JS listener, and a group signal and a PID signal look identical to atlas. Not implementable.
4. **Always detach, even with a terminal.** One rule everywhere, but the child would leave the terminal's foreground group: Ctrl-C would reach only atlas, job control (Ctrl-Z, `fg`) would stop atlas and not the child, and an interactive child would lose its controlling terminal and get SIGTTIN on reads. Rejected.

## Decision

Option 1, with one refinement of what counts as a terminal: besides a TTY on stdio, atlas also treats an openable `/dev/tty` (a controlling terminal behind redirected stdio, as in `atlas run -- job </dev/null >log 2>&1` typed at a shell) as a terminal. In that situation the job is still under the shell's job control, Ctrl-C and Ctrl-Z go to atlas's foreground group, and a child such as `git` or `ssh` may prompt through `/dev/tty`; detaching it would break all three. Without any terminal, as under CI runners, supervisors, cron, containers and `timeout` started from a script, there is nothing to lose by detaching. Whether the child shares atlas's group and whether atlas leaves SIGINT and SIGQUIT to the terminal is the same boolean, so the exemption is exactly as wide as the group membership that makes it safe.

That one boolean is also what AC-2 requires: a child that shares atlas's group can receive a group Ctrl-C exactly once only if atlas does not forward it too, because atlas cannot tell a terminal's SIGINT from one sent to its PID (see ari-cannot-tell-who-sent-a). So with a controlling terminal behind redirected stdio, atlas now leaves SIGINT and SIGQUIT to the group, as it already does with a TTY on stdio. This is a deliberate change of that case, not of "other" behaviour under AC-5: before, `kill -INT <atlas pid>` of such a job was forwarded, and a foreground Ctrl-C reached the child twice. After, the Ctrl-C reaches it once, and a SIGINT or SIGQUIT sent to atlas's PID alone is ignored, exactly as it is today for a job with a TTY on stdio. The way to interrupt such a job from outside the terminal is to signal its group (`kill -INT -<pgid>` or the shell's `kill -INT %1`), which reaches the child once because atlas does not forward it; the reference says so. The alternative rules were weighed: keeping SIGINT forwarding there (the child stays in the group) breaks AC-2 with a doubled Ctrl-C, and detaching the child there takes away its `/dev/tty` and the shell's job control over it, which is worse than requiring a group signal for an interrupt. Telling a foreground job from a background one would need `tcgetpgrp`, which neither Bun nor Node expose without native code, and the answer changes with `fg` and `bg` during the run.

Detaching applies on POSIX only, because on Windows `detached` would detach the child from the console and there are no process groups to protect against.

The `early` replay stays: removing it is in scope only if a test proves it unreachable, and the existing test reaches it through a synchronous `process.emit`, so it still guards against a signal that a listener sees before the child object exists.

Reaping and status propagation are unchanged: atlas still awaits `child.exited` and returns the child's exit code (128 plus the signal number when a signal ended it). Atlas being killed by a signal it handles still forwards and waits; being killed by SIGKILL leaves the child running, as it did for a PID SIGKILL before. The reference documents the new group SIGKILL case.

The changelog correction edits the 0.6 sentence in `packages/atlas/CHANGELOG.md` and the root `CHANGELOG.md` to "Ctrl-C from a terminal reaches the child once", which is what the 0.6 code did; the commit message of this change records the new behaviour for the next release entry. The copies in the other packages' changelogs belong to other units and are left alone.

## Acceptance criteria

- AC-1: Without a terminal (no TTY on stdin, stdout or stderr and no controlling terminal), `atlas run` starts the child in its own process group and forwards SIGTERM, SIGHUP, SIGINT, SIGQUIT, SIGUSR1 and SIGUSR2, so a SIGTERM, SIGINT or SIGHUP sent to atlas's whole process group, and one sent to atlas's PID, each reach the child exactly once; atlas returns the child's exit code and the child is gone when atlas exits.
- AC-2: With a terminal, either a TTY on stdio or only a controlling terminal behind redirected stdio, the child stays in atlas's foreground process group and a Ctrl-C (SIGINT to the group) reaches it exactly once.
- AC-3: The run section of `docs/reference.md` says when the child gets its own process group, that a terminal user should signal atlas's PID rather than its group, that a group-wide SIGKILL no longer reaches a child started without a terminal, and that such a child has no controlling terminal.
- AC-4: The atlas 0.6 entry in `packages/atlas/CHANGELOG.md` and the root `CHANGELOG.md` no longer claim without qualification that Ctrl-C reaches the child once; they say it holds from a terminal.
- AC-5: Every other atlas behaviour, including the replay of a signal that arrives before the child exists, the child's exit code and the removal of the signal listeners, is unchanged.

## Scope

- `packages/atlas/src/commands/run.ts`: decide terminal ownership once (stdio TTY or controlling terminal), pass `detached` to `Bun.spawn` when there is none on POSIX, and forward the terminal signals in that case as today.
- `packages/atlas/src/commands/run.test.ts`: new regression tests that spawn atlas in a new session without a terminal and signal its whole group with SIGTERM, SIGINT and SIGHUP, expecting one copy each and a child with no controlling terminal; a test with a controlling terminal behind redirected stdio expecting one Ctrl-C and a child that still has the terminal; the existing PID-forwarding tests spawn atlas in a new session too, so a developer's terminal does not change what they test.
- `packages/atlas/docs/reference.md`: the `run` paragraph on signals: what counts as a terminal, when the child gets its own process group, that with a terminal SIGTERM, SIGHUP, SIGUSR1 and SIGUSR2 go to atlas's PID while SIGINT and SIGQUIT go to the group, that a SIGINT or SIGQUIT sent to atlas's PID alone is ignored then, and the no-terminal SIGKILL and `/dev/tty` limits.
- `packages/atlas/CHANGELOG.md` and `CHANGELOG.md`: the one 0.6 sentence about Ctrl-C.
- `packages/atlas/README.md`: only if a statement there about signals is wrong; its exit-code table is correct and stays.
- Left alone: the other packages' changelogs, `@r5n/cli-core` and other atlas commands.

## Risks and open questions

- A child started without a terminal survives a group-wide SIGKILL or any signal atlas does not handle (for example SIGALRM) that kills atlas. Supervisors that kill a group with SIGKILL after a grace period usually send SIGTERM first, which atlas forwards and waits on; the reference states the limitation.
- With a terminal, `kill -TERM -<pgid>` and `timeout` started from an interactive shell still deliver SIGTERM twice. That is inherent to sharing the foreground group, which job control needs; the reference tells users to signal atlas's PID with SIGTERM, SIGHUP, SIGUSR1 or SIGUSR2, and to send SIGINT and SIGQUIT to the group instead, since atlas leaves those two to the terminal.
- A job started with a controlling terminal but redirected stdio, such as `atlas run -- server </dev/null >log 2>&1 &` or one under `nohup`, no longer passes on a SIGINT or SIGQUIT sent to atlas's PID alone: atlas ignores it, as it already does for a job with a TTY on stdio. A script that stops such a job with `kill -INT <pid>` must use `kill -INT -<pgid>` or SIGTERM instead. The reference states this; the trade-off and its reasons are in the Decision.
- The contract body's first sentence says the old code spawned the child "in its own process group"; "its" there means atlas's: the old code spawned the child without `detached`, inside atlas's group, as the Problem section says. The contract is frozen, so the wording is clarified here rather than there.
- Opening `/dev/tty` to probe for a controlling terminal has no side effect beyond a file descriptor that is closed at once; a failure of any kind (ENXIO, ENOENT, EACCES) means no terminal.
- A child that is detached loses access to `/dev/tty`; that is only the case when atlas itself has no controlling terminal, so there was no terminal to reach anyway.
- Editing a released changelog entry rewrites history readers may have quoted; the edit only narrows a claim that was false, and sisyphus keeps old entries verbatim, so it is not undone by the next release.
