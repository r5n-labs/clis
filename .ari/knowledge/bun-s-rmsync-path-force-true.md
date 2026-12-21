---
kind: "gotcha"
scope: ["packages/ariadne/tests/**"]
sources: ["bound-the-sleep-ledger-and-lock-and-protect"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-16"
---
Bun's rmSync(path, { force: true }) throws ERR_FS_EISDIR when path is a directory, empty or not, so a test can make one file deletion fail by putting a non-empty directory where the file was.
