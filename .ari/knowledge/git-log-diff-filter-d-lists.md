---
kind: "gotcha"
scope: []
sources: ["make-verify-trust-git-history-over-the-task"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-16"
---
git log --diff-filter=D lists no deletions made by merge commits unless it gets -m (with --full-history); with -m a merge appears once per parent, all parents in %P. ari verify's deletion log relies on it.
