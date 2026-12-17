---
kind: "gotcha"
scope: []
sources: ["give-review-agents-their-own-time-limit"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-16"
---
ari check --json does not refuse a changed gates hash: it reports gatesChanged and contractChanged and still evaluates the gates; only ari done refuses with FrozenGatesChanged. With ARI_TRUST_CONFIG=0 a review gate refuses first with ConfigNotTrusted, so a CLI test of the frozen gates asserts gatesChanged under a trusted environment.
