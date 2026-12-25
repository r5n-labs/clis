---
kind: "gotcha"
scope: []
sources: []
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-24"
---
On Linux, Bun's realpathSync throws ENOENT for a file that exists when another process replaces it by rename during the call; macOS does not. Resolve a file that is saved atomically with followLinks, or resolve only its directory, and prove such a fix on Linux: a macOS run passes with the bug
