---
kind: "constraint"
scope: []
sources: ["deliver-every-run-notification-at-least-once"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-18"
---
run.notify de-duplicates task events on (outcome, stage, reason, action), or (outcome, stage) for unavailable, against run/notify.json, so every recorder of a report entry that a lease backs must fill its stage through run-queue/drive.ts withStage or recordWithStage; a recorder that leaves stage null makes the queue and recovery build different keys and re-announces the task on every run.
