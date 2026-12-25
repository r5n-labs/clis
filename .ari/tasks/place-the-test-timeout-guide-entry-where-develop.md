---
title: "Place the test-timeout guide entry where develop does not edit"
pack: "autonomous"
priority: "high"
scope:
  - tools/AGENTS.md
lock:
  - tools/scripts/repository-guide.test.ts
  - tools/scripts/test-timeout.test.ts
depends: [read-the-test-timeout-in-process-so-a]
criteria:
  - id: "AC-1"
    text: "The `scripts/test-timeout.test.ts` entry of the tools guide keeps its text and stands straight after the `scripts/check-file-size.ts` entry, away from the `scripts/release-units.ts` and `scripts/npm-bootstrap-placeholder.ts` entries that dee2f544 (#226) rewrote on develop; no other line of the guide changes"
    checks: [guides]
checks:
  guides:
    run: bun test tools/scripts/repository-guide.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
The branch adds one entry to the Structure list of `tools/AGENTS.md`, between two entries that develop rewrote in dee2f544 (#226). Git reports a conflict because the lines are adjacent, although neither side changed the other's text. Moving the entry removes the conflict, so GitHub can squash the pull request.

A reviewer verifies it with `git diff a4dd7baa -- tools/AGENTS.md`, which shows one moved line, and with `git merge-tree --write-tree HEAD origin/develop`, which reports no conflict.
