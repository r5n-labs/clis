---
title: "Restore snapshots wholly under the snapshot lock"
pack: "autonomous"
priority: "high"
scope:
  - packages/ariadne/src/services/snapshots/**
  - packages/ariadne/tests/snapshots/**
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "A restore that is not a dry run takes the snapshot lock before it reads the entry and holds it until it has logged and pruned, so an entry that was pruned while the restore waited for the lock is refused ('no entry'), nothing is written and no restore is logged"
    checks: [stale-entry]
  - id: "AC-2"
    text: "Two restores that start at once cannot both act on what they read before the other finished: the log orders them as they committed, the second logs the bytes the first wrote as its 'before', and with a retention of two the loser is refused instead of pruning the only other copy of the bytes it replaced"
    checks: [concurrent]
  - id: "AC-3"
    text: "A restore reads the bytes it replaces again right before it writes each file, so the 'before' of the report and the log are the bytes that the write replaced, and a file that already holds the saved bytes at that point is left alone and reported as unchanged"
    checks: [reread]
  - id: "AC-4"
    text: "A dry run still takes no lock and writes nothing, every other restore, save and automatic snapshot behaves as before, and docs/design.md and docs/reference.md state that a restore holds the lock from the read of the entry to the log"
    checks: [dry-run, unchanged, docs-design, docs-reference]
checks:
  stale-entry:
    run: bun test packages/ariadne/tests/snapshots/restore-concurrency.test.ts --timeout 60000 -t "was pruned while the restore waited"
    expect: pass
    timeout: 300
  concurrent:
    run: bun test packages/ariadne/tests/snapshots/restore-concurrency.test.ts --timeout 60000 -t "at once"
    expect: pass
    timeout: 300
  reread:
    run: bun test packages/ariadne/tests/snapshots/restore-concurrency.test.ts --timeout 60000 -t "names twice"
    expect: pass
    timeout: 300
  dry-run:
    run: bun test packages/ariadne/tests/snapshots/restore-concurrency.test.ts --timeout 60000 -t "dry run"
    expect: pass
    timeout: 300
  unchanged:
    run: bun test packages/ariadne/tests/snapshots packages/ariadne/tests/memory/memory-locks.test.ts --timeout 60000
    expect: pass
    timeout: 900
  docs-design:
    run: grep -q "takes the snapshot lock before it reads the entry" packages/ariadne/docs/design.md
    expect: pass
    timeout: 60
  docs-reference:
    run: grep -q "takes the snapshot lock before it reads the entry" packages/ariadne/docs/reference.md
    expect: pass
    timeout: 60
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 3
---
`restoreSnapshot` read the snapshot entry and ran every check on it without `snapshots.lock`, and took the lock only around the writes, the log entry and the pruning. A TLA+ model of two ari processes and an editor (`snapshot.tla.ts`) found three consequences.

- **Two restores at once.** Both read their entry before either holds the lock. With a retention of two, the restore of the older entry prunes the newer one, and the restore of the newer one, which read it earlier, still writes the bytes of a pruned entry, so the log names an entry that is gone and the pruning decided over a history it never read. The restore also read its clock before it waited, so the log could list the restore that committed first as the later one.
- **A save during a restore.** The save prunes the entry that the restore has already read, and the restore logs `restores: <id>` for an entry that no longer exists.
- **An editor between the plan and the write.** The plan reads every file first and the writes follow, so with several designs an editor can change a later file while an earlier one is written, and its bytes are replaced without being kept.

The fix runs a real restore from `readSnapshot` to the log and the pruning under the lock, takes the log's timestamp under it, and reads each file's bytes again right before it writes them, so `before` is always what the write replaced. A dry run changes nothing and stays lock-free.

To verify: `bun test packages/ariadne/tests/snapshots/restore-concurrency.test.ts`. Its tests hold `snapshots.lock` themselves, start the real CLI, change the state while it waits and release the lock.
