---
title: "Read whether Codex trusts a project in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope: ["ariadne/**"]
lock: []
depends: ["answer-the-hook-events-of-an-agent-in"]
criteria:
  - id: "AC-1"
    text: "The hook of the user answers a session of Codex, stands back for the hooks of the project or says that it cannot tell, as TypeScript does for the same config.toml: quoted and dotted table names, inline tables, a file that is not valid, a file that cannot be read and a key that stands twice"
    checks: [codex]
  - id: "AC-2"
    text: "Where the readers of Blood and of Bun disagree about a file, ari never takes the project as trusted by Codex, and changes-from-ts.md lists the case with its reason"
    checks: [codex, listed]
  - id: "AC-3"
    text: "Everything else that a session starts with stays as it is"
    checks: [sessions]
  - id: "AC-4"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  codex:
    run: "sh ariadne/scripts/test.sh -k 'codex: '"
    expect: pass
    timeout: 900
  sessions:
    run: "sh ariadne/scripts/test.sh -k 'session: '"
    expect: pass
    timeout: 900
  listed:
    run: "! grep -q 'comes with the next change' ariadne/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
Codex runs the hooks of a project only when its `config.toml` trusts the project. The hook of the user has to know that, because it stands back where the hooks of the project run. So far it says "cannot tell" wherever there is a `config.toml`.

A wrong "trusted" is the bad answer: then the hook of the user stands back and nobody tells the agent the rules. "Not trusted" costs at most that an agent reads the rules twice.

Compare with TypeScript through `sh ariadne/scripts/record.sh <checkout> -k codex:`. No test may read the `config.toml` of the person who runs it.
