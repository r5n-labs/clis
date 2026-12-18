---
kind: "fact"
scope: []
sources: ["deliver-every-run-notification-at-least-once"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-18"
---
With run.notify set, ari run --all --watch takes lock.json between passes for the moment it delivers queued notifications (run-notify/deliver.ts, only while no lock exists, released in a finally and on an interrupt); the locked watch suites run without run.notify, so they still see no lock between passes, and fakeWatch reports nothing due unless a test calls setNotificationsDue.
