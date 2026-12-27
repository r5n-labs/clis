---
title: "Permission of a person in the shell policy of the ari hooks in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope: ["ariadne/**"]
lock: []
depends: ["shell-and-write-policy-of-the-ari-hooks"]
criteria:
  - id: "AC-1"
    text: "An agent may start the approval dialog exactly where TypeScript lets it: with a valid permission of the person, outside of a run of ari, and alone on the command line"
    checks: [permission, recordings]
  - id: "AC-2"
    text: "A permission that is damaged, is a directory, leads nowhere or may not be read permits nothing, and the answers are those of TypeScript"
    checks: [permission, recordings]
  - id: "AC-3"
    text: "When ari cannot tell the home directory, a command that asks for the permission ends in a failure, which the hook turns into a denial, and other commands are decided as before"
    checks: [permission]
  - id: "AC-4"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  permission:
    run: "sh ariadne/scripts/test.sh -k 'policy: the permission'"
    expect: pass
    timeout: 600
  recordings:
    run: "test -s ariadne/fixtures/typescript/policy-permission.txt"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
The shell policy asks for the permission of a person that lets agents start the approval dialog. Until now its caller had to say whether there is one. This task lets the policy read it through `services/presence/`, at the two places where `hooks/approve-policy.ts` of `packages/ariadne/src/services` does.

A permission that cannot be read may never count as one, and a failure while ari looks for it may never end in an allowed command.

Verify with `sh ariadne/scripts/test.sh -k 'policy: the permission'`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k policy:`.
