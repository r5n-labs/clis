---
title: "Set up the agents of a repository in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope: ["ariadne/**"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "Adding, removing and listing agents gives the same answers, texts, refusals and bytes of .ari/config.json as TypeScript, for every preset and role, and keeps the trust of a person only where TypeScript keeps it"
    checks: [agents]
  - id: "AC-2"
    text: "The change of the routing that an installation makes gives the same configuration, the same list of changes and the same refusals as TypeScript"
    checks: [agents]
  - id: "AC-3"
    text: "The program of an agent and its version are found as in TypeScript, and a program that never answers is ended with everything that it started"
    checks: [agents]
  - id: "AC-4"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md says which functions an installation calls"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  agents:
    run: "sh ariadne/scripts/test.sh -k 'agents: '"
    expect: pass
    timeout: 900
  guides:
    run: "grep -q 'routing_edit' ariadne/AGENTS.md && grep -q 'detect_binary' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
This ports `packages/ariadne/src/services/agents/` and `packages/ariadne/src/commands/agents.ts`. The installation needs the presets, the search for the programs of agents and the change of the routing, so this comes before it.

`.ari/config.json` belongs to the people of a repository: an edit keeps its comments, its order and its layout, and what ari would write is checked before it is written. The commands of the presets carry no flag that lets an agent work without permission.

Compare with TypeScript through `sh ariadne/scripts/record.sh <checkout> -k 'agents: '`. The carried trust is written below the home of the user, so its test asks `require_own_home` first. No test starts a real agent: the programs are stand-ins below the fixture.
