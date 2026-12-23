---
kind: "gotcha"
scope: []
sources: ["carry-an-unpublishable-release-into-the-next-release"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-21"
---
Never check out an older commit in the user's checkout to judge it: git overwrites, and on return deletes, ignored files that the older commit tracks (even in a dry run), the tip's ignore rules hide files that become untracked there, and submodules stay at the tip's commits. Judge it in a temporary 'git worktree add --detach' with its submodules initialised, and remove it with 'git worktree remove --force' in finally (sisyphus roll-pr-carry.ts).
