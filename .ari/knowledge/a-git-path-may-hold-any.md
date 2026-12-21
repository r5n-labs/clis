---
kind: "gotcha"
scope: ["packages/ariadne/src/services/verify/**"]
sources: ["check-paths-under-ari-and-every-commit-against"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-17"
---
A git path may hold any byte but NUL, so never mark commits in the same stream as their paths (git log -z --format=%x01%H --name-only): a file named \x01 or \x01<hash> starts a false commit and moves the paths after it. Read commits with git log -z --format=%H --raw --no-renames --root and parse by position, each path being the field after its own ':' raw entry (verify/commit-paths.ts); with -c a merge entry starts with '::' after an empty field. --root keeps a root commit's paths when log.showRoot is false.
