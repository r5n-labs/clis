---
kind: "gotcha"
scope: ["packages/ariadne/src/services/verify/**"]
sources: ["check-paths-under-ari-and-every-commit-against"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-17"
---
git show --remerge-diff (git 2.36+) lists only what a merge resolution changed beyond the automatic merge, prints nothing for a clean merge, and for an octopus merge prints a warning on stdout and no paths, so ari verify's coverage refuses octopus merges (VerifyOctopusMerge) instead of reading them.
