---
kind: "pattern"
scope: []
sources: ["verify-a-push-without-re-running-commands"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-20"
---
Plain ari verify (local mode, the pre-push hook) starts no command: services/verify.ts withoutCommands takes every planned gate for which startsCommand holds (runs and starts) out of the plan, and verify/reproduce.ts notRerun attests it once per gate kind and stage with NOT_RERUN. A new verify gate that starts a command must be a runs: true planned gate that carries its stage and starts, or local mode would run it.
