---
kind: "pattern"
scope: []
sources: ["verify-a-push-without-re-running-commands"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-20"
---
To pin which commands ari verify starts, use tests/helpers/verify-push.ts commandProbe: it puts a probe program and a git wrapper first on the CLI subprocess PATH, checks call 'probe <label>', and verifyProbed returns the labels (commands) and every 'worktree add' and 'write-tree' (gitCalls) of that one run; never assert a wall-clock budget.
