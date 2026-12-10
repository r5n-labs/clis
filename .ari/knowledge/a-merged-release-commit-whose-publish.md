---
kind: "gotcha"
scope: []
sources: ["claude-memory:c9a732bb637f3ab97c6ba8b21537ee92f1ff38887ee96fbc0bd6abc7ce69b147"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-10"
---
A merged release commit whose publish failed cannot be republished after a code fix, because the release source hash covers the whole tree and release.yml runs only on a chore(release): head commit. Merge the fix, revert the release commit in a pull request (never titled chore(release):), and let the workflow open a new release PR.
