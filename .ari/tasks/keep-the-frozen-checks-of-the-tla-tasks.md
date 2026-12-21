---
title: "Keep the frozen checks of the TLA tasks selecting their tests"
pack: "basic"
priority: "high"
scope: ["packages/argus/tests/services/cache-lock.test.ts", "packages/ariadne/tests/snapshots/restore-concurrency.test.ts"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "The frozen check reclaim-race of replace-a-stale-argus-lock-without-taking-a ('-t \"put back\"') selects at least one passing test that pins its outcome on today's code: a run that judged run.lock stale while another run took the lock refuses with 'Argus cache is locked', leaves exactly one holder and no retired file. The test's title states today's mechanism truthfully: the live lock is never moved, so it never has to be put back"
    checks: [argus-put-back, argus-file]
  - id: "AC-2"
    text: "The frozen check reread of restore-snapshots-wholly-under-the-snapshot-lock ('-t \"names twice\"') selects at least one passing test through the real CLI: a restore of an entry that names a design twice writes it once, reports the bytes it replaced as 'before', and reports the second listing as unchanged because it reads the bytes again right before each write; the restore log records one written file"
    checks: [snapshot-names-twice, snapshot-file]
checks:
  argus-put-back:
    run: bun test packages/argus/tests/services/cache-lock.test.ts -t "put back" --timeout 60000
    expect: pass
    timeout: 300
  argus-file:
    run: bun test packages/argus/tests/services/cache-lock.test.ts --timeout 60000
    expect: pass
    timeout: 600
  snapshot-names-twice:
    run: bun test packages/ariadne/tests/snapshots/restore-concurrency.test.ts --timeout 60000 -t "names twice"
    expect: pass
    timeout: 300
  snapshot-file:
    run: bun test packages/ariadne/tests/snapshots/restore-concurrency.test.ts --timeout 60000
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check packages/argus packages/ariadne
  - bun run lint:size
budget:
  attempts: 3
---
`git push` runs `ari verify`, which re-runs the frozen checks of every task in the unpushed commits. Two of them now select no test, and Bun fails a `-t` filter that matches nothing, so the push is refused.

- `replace-a-stale-argus-lock-without-taking-a` selects `-t "put back"`. Its first mechanism moved the live lock away and linked it back; the review task `address-review-reclaim-a-stale-argus-lock-without` replaced that with an in-place overwrite that never moves a live lock, and renamed the test to "is never moved". That test still pins the criterion's outcome (refusal with "Argus cache is locked", one holder, no retired file), so its title now also says that the live lock never has to be put back, which is true of today's code and keeps the "never moved" selector of the review task.
- `restore-snapshots-wholly-under-the-snapshot-lock` selects `-t "names twice"`. The review commit replaced the test of an entry that names a design twice with tests that edit a design between the plan and the write. The integrity check still accepts duplicate paths and the restore still reads each file again right before it writes it, so a design named twice is written once and its second listing is reported unchanged. A test of exactly that, through the CLI, is restored.

No production code changes. Frozen contracts and records under `.ari/tasks` are not edited.

To verify, run both frozen commands verbatim and the two whole test files (see the checks).
