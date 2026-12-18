---
title: "Clean up only the run's own worktrees and stale locks"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/run-queue/**
  - packages/ariadne/src/services/process-space.ts
  - packages/ariadne/src/services/doctor/run-state.ts
  - packages/ariadne/tests/cli/run-worktree-cleanup.test.ts
  - packages/ariadne/tests/cli/run-worktree-submodules.test.ts
  - packages/ariadne/tests/cli/run-lock-space.test.ts
  - packages/ariadne/tests/cli/run-cleanup-docs.test.ts
  - packages/ariadne/tests/services/run-lock.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
  - .ari/designs/clean-up-only-the-run-s-own-worktrees.md
lock:
  - packages/ariadne/tests/cli/run-recovery.test.ts
  - packages/ariadne/tests/cli/doctor-run.test.ts
  - packages/ariadne/tests/cli/doctor.test.ts
  - packages/ariadne/tests/cli/run-queue.test.ts
  - packages/ariadne/tests/cli/run-integration.test.ts
  - packages/ariadne/tests/cli/run-worktrees.test.ts
  - packages/ariadne/tests/cli/workers-crash.test.ts
  - packages/ariadne/tests/cli/run-docs.test.ts
  - packages/ariadne/tests/cli/run-ledger-docs.test.ts
depends: [keep-the-run-going-when-one-task-breaks]
criteria:
  - id: "AC-1"
    text: "ari never runs git worktree prune: removing a task worktree whose directory is gone deletes only that worktree's registration, with git worktree remove <path> when git worktree list --porcelain names the path and nothing at all when it does not; recovery of a lease whose worktree directory is gone removes that registration before it drops the lease, but only while the worktrees location directory itself exists; when the location is missing while git still lists the worktree, as on a volume that is not mounted, nothing is removed and the lease stays skipped and kept on every run, until the location is back or a person removes the registration, with a reason that names the location and the commands to mount it or to remove the registration; when a person deletes a task worktree's directory, the next run starts the task afresh and integrates it, no git call of the run is worktree prune, and another worktree whose directory is missing keeps its registration"
    checks: [worktree-cleanup]
  - id: "AC-2"
    text: "lock.json records processSpace, the sha256 of a fixed prefix with the kernel's boot id and the process's pid namespace (on Linux /proc/sys/kernel/random/boot_id and the target of /proc/self/ns/pid, on macOS kern.bootsessionuuid read through /usr/sbin/sysctl), never the raw values, and null when they cannot be read; a lock's owner is judged by its pid and start token when both processSpace values are present and equal, and otherwise exactly as before by its host name, so equal processSpace values make a lock this machine's even under a changed host name while different or missing ones never outweigh different host names; a dead lock written in this process space before a host rename is taken over, a lock with another processSpace and another host is refused as another machine's, a lock written by ari 0.10 (no processSpace key) reads and behaves as before, and ari doctor's run lock check uses the same rule"
    checks: [run-lock]
  - id: "AC-3"
    text: "When git refuses to remove a task worktree whose submodules were initialised (its git directory, resolved through taskGit, holds modules), kept names that cause, the command that shows the submodules' state and the commits that exist only there (git -C <worktree> submodule foreach 'git status --short; git log --oneline HEAD --not --remotes') and the command a person runs to remove it (git worktree remove --force <worktree>), on every run until it is gone; no git call of ari passes --force to git worktree remove"
    checks: [submodules]
  - id: "AC-4"
    text: "docs/reference.md and docs/design.md describe the targeted removal, the missing-location rule, processSpace in lock.json and the lock rule, and README.md says that a run.setup which initialises submodules leaves each integrated task's worktree for a person to remove; the new documentation test asserts these texts and that lock.json's key list names processSpace; the earlier tasks' tests, the locked recovery, doctor, queue, integration and worktree suites pass unchanged and the command drift test passes"
    checks: [earlier, unchanged, docs]
checks:
  worktree-cleanup:
    run: bun test packages/ariadne/tests/cli/run-worktree-cleanup.test.ts --timeout 30000
    expect: pass
    timeout: 600
  run-lock:
    run: bun test packages/ariadne/tests/services/run-lock.test.ts packages/ariadne/tests/cli/run-lock-space.test.ts --timeout 30000
    expect: pass
    timeout: 300
  submodules:
    run: bun test packages/ariadne/tests/cli/run-worktree-submodules.test.ts --timeout 30000
    expect: pass
    timeout: 600
  earlier:
    run: bun test packages/ariadne/tests/cli/run-resume.test.ts packages/ariadne/tests/cli/run-resume-setup.test.ts packages/ariadne/tests/cli/run-resume-waits.test.ts packages/ariadne/tests/cli/run-resume-verify.test.ts packages/ariadne/tests/cli/workers-resume.test.ts packages/ariadne/tests/cli/run-isolation.test.ts packages/ariadne/tests/cli/run-isolation-recovery.test.ts packages/ariadne/tests/cli/run-interrupt.test.ts packages/ariadne/tests/cli/run-resume-docs.test.ts packages/ariadne/tests/cli/run-isolation-docs.test.ts --timeout 30000
    expect: pass
    timeout: 1200
  unchanged:
    run: bun test packages/ariadne/tests/cli/run-recovery.test.ts packages/ariadne/tests/cli/doctor-run.test.ts packages/ariadne/tests/cli/doctor.test.ts packages/ariadne/tests/cli/run-queue.test.ts packages/ariadne/tests/cli/run-integration.test.ts packages/ariadne/tests/cli/run-worktrees.test.ts packages/ariadne/tests/cli/workers-crash.test.ts --timeout 30000
    expect: pass
    timeout: 900
  docs:
    run: bun test packages/ariadne/tests/cli/run-cleanup-docs.test.ts packages/ariadne/tests/cli/run-docs.test.ts packages/ariadne/tests/cli/run-ledger-docs.test.ts packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
`run-queue/worktree.ts` `removeWorktree` runs `git worktree prune` when a task worktree's directory is missing. Prune deletes the registration of every worktree whose directory is missing, including a person's worktree on an unmounted volume, whose staged index is lost with it. Recovery of a lease whose worktree was deleted by hand drops only the lease. The stale registration then makes `git worktree add` fail on every later run ("is a missing but already registered worktree"). The run lock's liveness compares host names, so a stale lock of this machine looks foreign after a host rename. That is common on macOS, and the run then refuses until a person deletes `lock.json`. A `run.setup` that initialises submodules makes git refuse every plain `git worktree remove`, and the kept entry does not say why or what to do.

This task removes only the named worktree's registration, and only while the worktrees location is there; adds a hashed process-space identity (boot and pid namespace) to `lock.json`, which proves a shared process table without ever overriding a different host name; and names the submodule cause and the person's commands in `kept`. ari itself still never forces a removal.

Verify with the new tests: a hand-deleted task worktree is started afresh, while a moved user worktree keeps its registration and the git call log shows no `worktree prune`; a worktrees location that is moved away keeps every lease until it is back or a person removes the registration; a dead lock of this process space under another host name is taken over, while one of another process space and host is refused; a worktree with an initialised submodule is kept with the commands.
