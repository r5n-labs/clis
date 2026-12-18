---
kind: "gotcha"
scope: []
sources: ["clean-up-only-the-run-s-own-worktrees"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-18"
---
The test preload sets protocol.file.allow=user through GIT_CONFIG_COUNT, which outranks repository config, so a submodule fixture needs -c protocol.file.allow=always on the command line (also inside run.setup); git refuses to remove a linked worktree whose own git directory holds modules (git rev-parse --git-path modules) even after git submodule deinit --all.
