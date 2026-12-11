---
kind: "decision"
scope: []
sources: ["keep-the-run-queue-watching-for-new-work"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-11"
---
ari covers the run loop, task queue, worktree dispatch and review burndown of a full SDLC orchestrator while keeping git as the source of truth. The gaps being closed are a watching run queue, notifications when a run needs a person, task priority and labels, and more agent presets. Deliberately out of scope: pushing or landing to remotes, an MCP server, a daemon, a database and an epic or release hierarchy, because they move authority out of git and CI.
