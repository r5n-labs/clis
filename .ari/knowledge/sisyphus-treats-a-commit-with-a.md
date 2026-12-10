---
kind: "gotcha"
scope: []
sources: ["claude-memory:c9a732bb637f3ab97c6ba8b21537ee92f1ff38887ee96fbc0bd6abc7ce69b147", "claude-memory:63898df929c65b8a07591a0dc209e44fd6c30a657b890fcf5519a08946cdcdbd"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-10"
---
Sisyphus treats a commit with a '!:' subject or a 'BREAKING CHANGE:' body line as breaking, and a squash merge copies every commit message into its body, so one such line gives every package the commit touches a major bump. The owner keeps majors lowered to minor until a deliberate major: word behaviour changes as 'Behaviour change:' instead.
