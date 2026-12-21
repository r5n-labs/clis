---
kind: "gotcha"
scope: []
sources: ["wait-for-the-lease-before-killing-a-run"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-21"
---
A test that SIGKILLs an ari run, worker or person's run while its agent runs, or whose agent changes the lease, must first wait until the lease records the agent group (tests/helpers/agent-group.ts waitForRecordedGroup, or AWAIT_RECORDED_GROUP inside an agent script): runTrustedProcess writes the group into the lease only after the spawn and a synchronous ps start-token call on macOS, so an earlier kill leaves a group that recovery cannot prove and never stops.
