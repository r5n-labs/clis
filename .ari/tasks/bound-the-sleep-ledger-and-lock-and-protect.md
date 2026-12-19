---
title: "Bound the sleep ledger and lock and protect memory state"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/sleep.ts
  - packages/ariadne/src/services/sleep-*.ts
  - packages/ariadne/src/services/ledger-files.ts
  - packages/ariadne/src/services/knowledge.ts
  - packages/ariadne/src/services/store.ts
  - packages/ariadne/src/services/private-files.ts
  - packages/ariadne/src/services/snapshots/**
  - packages/ariadne/src/services/hooks/policy.ts
  - packages/ariadne/src/services/run-ledger/turns.ts
  - packages/ariadne/src/commands/memory/**
  - packages/ariadne/src/commands/snapshot-render.ts
  - packages/ariadne/tests/**
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/README.md
  - SECURITY.md
  - .ari/designs/bound-the-sleep-ledger-and-lock-and-protect.md
lock:
  - packages/ariadne/tests/memory/sleep-dry-run.test.ts
  - packages/ariadne/tests/memory/sleep-rehearsal.test.ts
  - packages/ariadne/tests/memory/sleep-due.test.ts
  - packages/ariadne/tests/memory/sleep-dedup.test.ts
  - packages/ariadne/tests/memory/knowledge-budget.test.ts
  - packages/ariadne/tests/snapshots/restore.test.ts
  - packages/ariadne/tests/snapshots/save.test.ts
  - packages/ariadne/tests/snapshots/auto.test.ts
  - packages/ariadne/tests/hooks/memory-events.test.ts
  - packages/ariadne/tests/hooks/sleep-on-stop.test.ts
  - packages/ariadne/tests/cli/run-queue.test.ts
  - packages/ariadne/tests/cli/memory.test.ts
  - packages/ariadne/tests/cli/local-knowledge.test.ts
  - packages/ariadne/tests/cli/memory-browser-actions.test.ts
  - packages/ariadne/tests/cli/memory-browser-local.test.ts
  - packages/ariadne/tests/cli/install-summary.test.ts
  - packages/ariadne/tests/services/store.test.ts
depends:
  - refuse-copies-of-local-knowledge-on-every-committed
  - archive-only-exact-duplicates-and-hold-the-knowledge
criteria:
  - id: "AC-1"
    text: "A deterministic sleep pass that prunes no journal and archives no entry writes no ledger entry and reports ledger: null (the key stays present in JSON; text mode prints 'Ledger entry: none, nothing changed'); every command that writes a ledger entry (pass, apply, undo) deletes the oldest entries beyond SLEEP_LEDGER_KEEP (200), ordered by their timestamp ids from the file names without reading them, never the entry it just wrote, only after its work has succeeded and while it still holds the sleep lock; a deletion that fails leaves the file, never fails the command, and adds a warning naming the file to the report (an optional warnings key, present only then, so the pinned JSON keys stay); the review's reproduction (three no-op passes) leaves no ledger file, 205 passes that each prune a journal leave exactly 200 files with the newest ids, and ari memory --sleep --undo still undoes the latest entry that changed knowledge; the tests that pinned a ledger id for a no-op pass are changed to a pass that prunes a journal, and no other assertion of theirs is weakened"
    checks: [ledger-growth, sleep-unchanged, sleep-updated]
  - id: "AC-2"
    text: "The pre-compact hook runs the sleep pass only when it is due (sleepWhenPending), as the stop hook does; neither hook runs a pass while ari run drives the agent (insideRun), so parallel run workers never consolidate memory in their worktrees, while ari memory --sleep run by hand inside a run still works; the snapshot that pre-compact saves is unchanged"
    checks: [state-files, hooks-unchanged]
  - id: "AC-3"
    text: "Sleep ledger entries, snapshot entries and task journals are created with mode 0600, and the directories that hold them (<git-path>/ari/sleep, <git-path>/ari/snapshots, <git-path>/ari/journal) are set to mode 0700 on every write, including directories that an earlier version created with a wider mode; temporary files never hold the content with a wider mode; the tests skip the mode assertions only where the platform has no POSIX modes"
    checks: [state-files, snapshots-unchanged]
  - id: "AC-4"
    text: "Archiving and unarchiving a committed entry (ari memory <id> --archive and --unarchive, and the memory browser's actions) read and rewrite the entry while holding the sleep lock, so they cannot interleave with a pass, an apply or an undo; with the sleep lock held by a live process they fail after the lock deadline with 'Another ari process is still changing the sleep ledger' and change nothing; ari memory --restore re-plans its writes inside the snapshot lock, so a file that changed while the restore waited is compared and logged with its current hash, and a restore whose re-plan has nothing to write logs no entry"
    checks: [state-locks, snapshots-unchanged, memory-unchanged]
  - id: "AC-5"
    text: "docs/design.md (Sleep, Snapshots and the memory locks), docs/reference.md (ari memory --sleep JSON ledger null, ari memory --sleep --undo and retention, the hooks) and README.md describe the no-op rule, the retention of 200 entries and that undo cannot reach a pruned entry, the hooks' behaviour inside a run, the private modes, and the locks; SECURITY.md says that journals, ledgers and snapshots stay in the clone with mode 0600; the command drift test passes"
    checks: [drift, ledger-growth]
checks:
  ledger-growth:
    run: bun test packages/ariadne/tests/memory/sleep-ledger-growth.test.ts --timeout 30000
    expect: pass
    timeout: 600
  state-files:
    run: bun test packages/ariadne/tests/memory/memory-state-files.test.ts --timeout 30000
    expect: pass
    timeout: 600
  state-locks:
    run: bun test packages/ariadne/tests/memory/memory-locks.test.ts --timeout 60000
    expect: pass
    timeout: 600
  sleep-updated:
    run: bun test packages/ariadne/tests/memory/sleep.test.ts packages/ariadne/tests/memory/sleep-ledger.test.ts packages/ariadne/tests/memory/sleep-undo.test.ts --timeout 30000
    expect: pass
    timeout: 600
  sleep-unchanged:
    run: bun test packages/ariadne/tests/memory/sleep-dry-run.test.ts packages/ariadne/tests/memory/sleep-rehearsal.test.ts packages/ariadne/tests/memory/sleep-due.test.ts packages/ariadne/tests/memory/sleep-dedup.test.ts packages/ariadne/tests/memory/knowledge-budget.test.ts --timeout 30000
    expect: pass
    timeout: 900
  hooks-unchanged:
    run: bun test packages/ariadne/tests/hooks/memory-events.test.ts packages/ariadne/tests/hooks/sleep-on-stop.test.ts packages/ariadne/tests/cli/run-queue.test.ts --timeout 30000
    expect: pass
    timeout: 900
  snapshots-unchanged:
    run: bun test packages/ariadne/tests/snapshots/restore.test.ts packages/ariadne/tests/snapshots/save.test.ts packages/ariadne/tests/snapshots/auto.test.ts packages/ariadne/tests/services/store.test.ts --timeout 30000
    expect: pass
    timeout: 600
  memory-unchanged:
    run: bun test packages/ariadne/tests/cli/memory.test.ts packages/ariadne/tests/cli/local-knowledge.test.ts packages/ariadne/tests/cli/memory-browser-actions.test.ts packages/ariadne/tests/cli/memory-browser-local.test.ts packages/ariadne/tests/cli/install-summary.test.ts --timeout 30000
    expect: pass
    timeout: 900
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
Every sleep pass writes a ledger file even when it changed nothing, and nothing ever deletes one, so the stop and pre-compaction hooks grow `<git-path>/ari/sleep/` without bound; the pre-compaction hook runs a full pass even when nothing is due, and both hooks run passes inside the worktrees of `ari run` workers. Ledger entries, snapshots (which hold the context pack, local knowledge included) and journals (which hold shell commands) are written with the default umask, usually 0644. `ari memory <id> --archive` rewrites a committed entry without any lock, `--unarchive` reads the entry before its lock, and `ari memory --restore` plans its writes before taking the snapshot lock.

This task makes a no-op pass write nothing, keeps the newest 200 ledger entries (pruned only after a command's work has succeeded, with a failed deletion reported as a warning), runs the hooks' passes only when due and never inside a run, writes these state files privately, and moves the archive, unarchive and restore reads inside their locks. The design is `.ari/designs/bound-the-sleep-ledger-and-lock-and-protect.md`. A reviewer verifies it with `tests/memory/sleep-ledger-growth.test.ts` (the review's ledger reproduction turned into the correct outcome, and retention), `tests/memory/memory-state-files.test.ts` (modes, the hooks inside a run and pre-compact only when due) and `tests/memory/memory-locks.test.ts` (archive, unarchive and restore under their locks, driven by a lock file held by the test process). Three existing sleep test files change only where they pinned a ledger id for a pass that did nothing.
