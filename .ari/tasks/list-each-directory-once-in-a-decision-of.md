---
title: "List each directory once in a decision of the ari hooks in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope: ["ariadne/**"]
lock: []
depends: ["permission-of-a-person-in-the-shell-policy"]
criteria:
  - id: "AC-1"
    text: "While ari decides about one command or one edit it lists no directory twice, however many files and commands the question names; a count of the listings shows it"
    checks: [listings]
  - id: "AC-2"
    text: "The decisions stay those of TypeScript, also for names in another case, for links and for directories that ari may not enter"
    checks: [decisions]
  - id: "AC-3"
    text: "What ari found out about a path lasts for one question only: the next one sees a file that was renamed or a link that was changed in between"
    checks: [listings]
  - id: "AC-4"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md says how a decision keeps what it found out"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  listings:
    run: "sh ariadne/scripts/test.sh -k 'path: known places'"
    expect: pass
    timeout: 600
  decisions:
    run: "sh ariadne/scripts/test.sh -k 'policy: rules' && sh ariadne/scripts/test.sh -k 'policy: a '"
    expect: pass
    timeout: 900
  guides:
    run: "grep -q 'KnownPlaces' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
The hooks before a command and before an edit run for everything that an agent does, so people feel how long they take. On macOS ari has to list a directory to learn how the file system spells a name in it, and it did that for every directory above every path, again and again in one decision.

The finder of the projects, which lives for one question, now keeps what was listed and which place each path leads to. Nothing is kept in a file, and nothing outlasts the question.

Verify with `sh ariadne/scripts/test.sh -k 'path: known places'`, and compare the decisions with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k policy:`.
