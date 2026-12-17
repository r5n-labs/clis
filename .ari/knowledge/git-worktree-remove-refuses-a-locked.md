---
kind: "gotcha"
scope: []
sources: ["resume-a-stranded-run-lease-once-its-cause"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-17"
---
git worktree remove refuses a locked worktree even with a single --force (it needs -f -f or 'git worktree unlock' first), so any removal command that ari prints for a kept worktree must name the unlock when 'git worktree list --porcelain' shows the worktree locked.
