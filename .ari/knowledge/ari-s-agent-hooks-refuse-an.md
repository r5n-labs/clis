---
kind: "gotcha"
scope: []
sources: ["run-ari-verify-against-the-base-in-ci"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-20"
---
ari's agent hooks refuse an Edit of .ari/tasks/<id>.json and an rm -rf of a directory holding .ari even inside a scratch clone, so an agent cannot stage a record-forgery simulation or remove such a clone; simulate other verify failures (a failing check, an out-of-scope path) and leave scratch clones for scratchpad cleanup.
