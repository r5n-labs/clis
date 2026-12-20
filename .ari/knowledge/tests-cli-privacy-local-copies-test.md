---
kind: "gotcha"
scope: []
sources: ["rerun-a-turn-whose-agent-group-vanished-and"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-19"
---
tests/cli/privacy-local-copies.test.ts 'a question that ari composes' asserts that the task record does not contain db7, and the record holds a random base commit hash, so it fails about once in a hundred runs when the hash happens to contain db7; rerun it before suspecting a change.
