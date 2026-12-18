---
kind: "gotcha"
scope: []
sources: ["clean-up-only-the-run-s-own-worktrees"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-18"
---
A submodule repository that git keeps under .git/worktrees/<name>/modules after its worktree directory is deleted still sets core.worktree into that directory, so 'git --git-dir=<repo> log' fails with 'cannot chdir' (exit 128); pass --work-tree=. (log never touches it). git -C <repo> and -c core.bare=true fail the same way (git 2.54).
