---
kind: "pattern"
scope: []
sources: ["wait-for-the-lease-before-killing-a-run"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-21"
---
To prove a race with the lease write after an agent spawn, put a slow ps stand-in (a script that sleeps, then execs /bin/ps with the same arguments) first on PATH for a whole scratch bun test run: cliEnv passes that PATH to every spawned ari, so startToken takes the delay and the window between the agent's first marker and the lease's agent record widens to it.
