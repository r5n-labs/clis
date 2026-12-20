---
kind: "gotcha"
scope: []
sources: ["rerun-a-turn-whose-agent-group-vanished-and"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-19"
---
The queue agent's leader file in run-queue tests is rewritten by every turn (echo $$ at the start of the script), so a test that asserts a recovery detail naming the old agent group must read the leader pid before the next run starts a turn.
