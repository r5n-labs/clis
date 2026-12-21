---
title: "Address review: Restore snapshots entirely under the snapshot lock"
pack: "basic"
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
    text: "A restore that finds, while it writes, that a design it planned to write has become a symbolic link or a path that is not a regular file stops at that file, logs the files it had already written with the bytes they replaced, and fails naming the log entry; when it had written nothing it fails with 'Nothing was changed' and logs nothing"
    checks: [link-after-plan]
  - id: "AC-2"
    text: "The bytes that an editor wrote after the plan and before the write are the 'before' of the report and of the log; the test pins that with a real edit between the plan and the write, not with an entry that names a design twice"
    checks: [editor-bytes]
  - id: "AC-3"
    text: "A save reads the clock for its entry while it holds the snapshot lock, like a restore, so the ids of saves and restores follow the order of their commits"
    checks: [clocks]
  - id: "AC-4"
    text: "The tests of two restores at once and of a pruned entry wait until their children have planned and reached the lock instead of a fixed pause, so they fail on the previous code however loaded the machine is"
    checks: [stale-entry, concurrent]
  - id: "AC-5"
    text: "A dry run still takes no lock and writes nothing, every other restore, save and automatic snapshot behaves as before, and docs/design.md and docs/reference.md state what a restore does when a path turns into a link while it writes"
    checks: [dry-run, unchanged, docs-design, docs-reference]
checks:
  link-after-plan:
    run: bun test packages/ariadne/tests/snapshots/restore-concurrency.test.ts --timeout 60000 -t "became a symbolic link after the plan"
    expect: pass
    timeout: 300
  editor-bytes:
    run: bun test packages/ariadne/tests/snapshots/restore-concurrency.test.ts --timeout 60000 -t "an editor wrote after the plan"
    expect: pass
    timeout: 300
  clocks:
    run: bun test packages/ariadne/tests/snapshots/restore-concurrency.test.ts packages/ariadne/tests/snapshots/save.test.ts --timeout 60000 -t "timestamp of its"
    expect: pass
    timeout: 300
  stale-entry:
    run: bun test packages/ariadne/tests/snapshots/restore-concurrency.test.ts --timeout 60000 -t "was pruned while the restore waited"
    expect: pass
    timeout: 300
  concurrent:
    run: bun test packages/ariadne/tests/snapshots/restore-concurrency.test.ts --timeout 60000 -t "at once"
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
    run: grep -q "stops the restore at that file" packages/ariadne/docs/design.md
    expect: pass
    timeout: 60
  docs-reference:
    run: grep -q "stops at that file" packages/ariadne/docs/reference.md
    expect: pass
    timeout: 60
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 3
---
This follows the review of `restore snapshots wholly under the snapshot lock` (the restore now holds `snapshots.lock` from the read of the entry to the log). The review closed the three findings of the model and left these defects.

- **A partial restore that is not logged.** `applyPlan` inspects each design again just before it writes it and threw when the path had become a link or not a regular file. A restore that had already written an earlier design then ended with no log entry, so the bytes that it replaced were lost, under a hint that said nothing was changed, and `docs/design.md` said that a link is refused before anything is written. The restore now stops at that file, logs what it had written and fails with the entry's id, and the document says when a link is refused before any write and what happens when one appears during the writes.
- **Tests that do not fail reliably on the old code.** The tests of a pruned entry and of two restores at once paused for a fixed 1500 ms before they changed the history, which an old restore passes when the machine is loaded. They now wait for a dry run that reads and plans like the children to finish, then for a short margin. The test of the bytes that an editor wrote used an entry that names a design twice, which only works because the integrity check accepts duplicate paths; it now edits the file between the plan and the write, through the clock that a restore reads once it has decided to write and still holds the lock.
- **A save reads its clock before the lock.** `saveSnapshot` read its clock before it waited for `snapshots.lock`, so a save and a restore, or two saves, could commit in a different order from their ids, which pruning and the latest-save comparison rely on. The save reads the clock once it holds the lock.

Verify with `bun test packages/ariadne/tests/snapshots packages/ariadne/tests/memory/memory-locks.test.ts`.
