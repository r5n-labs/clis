---
kind: "fact"
scope: []
sources: ["run-ari-verify-against-the-base-in-ci"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-20"
---
ari verify --base <full commit SHA> works (no ref name needed). Measured: verify --base of #192's range (2 tasks, 16 distinct commands, run one after another) took 926 s on a 16-core Mac at load 5 to 19, which is why CI's Ariadne Verify job has timeout-minutes 45.
