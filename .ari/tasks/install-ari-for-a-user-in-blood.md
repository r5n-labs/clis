---
title: "Install ari for a user in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope: ["ariadne/**"]
lock: []
depends: ["answer-the-hook-events-of-an-agent-in"]
criteria:
  - id: "AC-1"
    text: "No test of an installation starts when a path that ari would write, restore or remove leads out of its fixture. A check that only computes paths shows the refusal for each of these paths, in Blood and in TypeScript"
    checks: [guard, guard-typescript]
  - id: "AC-2"
    text: "The plan, the preview, the installation, its self check and the manifest are those of TypeScript for every choice of agents, for links, for skills that ari did not write and for settings that ari cannot read"
    checks: [user-install]
  - id: "AC-3"
    text: "Each version goes on where the other one stopped, and an installation that fails leaves every file of a person as it was"
    checks: [user-install]
  - id: "AC-4"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  guard:
    run: "sh ariadne/scripts/test.sh -k 'install-guard: '"
    expect: pass
    timeout: 900
  guard-typescript:
    run: bun test ariadne/scripts/own-home.test.ts
    expect: pass
    timeout: 120
  user-install:
    run: "sh ariadne/scripts/test.sh -k 'user-install: '"
    expect: pass
    timeout: 900
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
`ari install --scope user` writes into the settings of every agent, into two directories for skills and into `~/.ari`. On 27 December a test of this code reached the real home of a person and removed a file there. So the guard comes first, before anything that writes: it asks the functions that the installation itself uses for their paths, follows links to their ends and refuses to start when one of them lies outside of the fixture.

The guard names no fixed path. It also reads the list of directories that ari made, because the removal of empty directories follows that list.

Signing, the permission for agents, the command with its texts and `ari uninstall` come in tasks of their own.
