---
kind: "gotcha"
scope: []
sources: ["sign-decisions-with-ssh-keys-and-verify-them"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-17"
---
Bun's toEqual is typed against the received value, so an expected object that holds asymmetric matchers such as expect.stringContaining fails bun check; use toMatchObject for it.
