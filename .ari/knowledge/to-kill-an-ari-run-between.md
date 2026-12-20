---
kind: "pattern"
scope: []
sources: ["rerun-a-turn-whose-agent-group-vanished-and"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-19"
---
To kill an ari run between an agent's exit and its next git call in a test, give gitShim in tests/helpers/run-queue.ts both killOn and armedBy, a file that the agent creates as its last action; the shim then kills its parent (the run) once, at the first matching git call after the agent exited.
