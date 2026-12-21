---
kind: "gotcha"
scope: ["packages/ariadne/src/services/private-files.ts"]
sources: ["bound-the-sleep-ledger-and-lock-and-protect"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-16"
---
tests/snapshots/auto.test.ts seals the snapshot directory with mode 0555 and expects the save to fail, so code that makes ari's state directories private must clear only the group and other bits (mode & 0o700) and never chmod to exactly 0700, which would give the owner write access back.
