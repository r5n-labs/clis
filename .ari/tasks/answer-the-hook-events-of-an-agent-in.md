---
title: "Answer the hook events of an agent in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope: ["ariadne/**"]
lock: []
depends: ["list-each-directory-once-in-a-decision-of"]
criteria:
  - id: "AC-1"
    text: "An agent that starts a session gets the same text, notice and warnings as from TypeScript: the brief or the context pack, the next action, the setup line, the rules and the import hint, for the hooks of a project and for those of a user"
    checks: [sessions]
  - id: "AC-2"
    text: "The other events get the decision, the warnings and the files of TypeScript: the answers before an edit and before a command, the journal after a tool, the marker at a stop, the snapshot before a compaction and the sleep pass"
    checks: [events]
  - id: "AC-3"
    text: "What ari cannot check before an edit or before a command it denies, also after 20 seconds; every other event goes on with a warning"
    checks: [events]
  - id: "AC-4"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md says how a hook event is answered"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  sessions:
    run: "sh ariadne/scripts/test.sh -k 'session: '"
    expect: pass
    timeout: 900
  events:
    run: "sh ariadne/scripts/test.sh -k 'event: '"
    expect: pass
    timeout: 900
  guides:
    run: "grep -q 'respond_to_hook' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
This is the third and last part of the hooks in Blood. The first two install the hooks and decide about edits and commands; this one is the command `ari hook` that an agent runs, with its six events and the start of a session.

The command runs before everything that an agent does. It must never answer "allowed" because something failed, and it must never hold an agent up because of a problem with a session text, a journal or a notice.

Compare with TypeScript through `sh ariadne/scripts/record.sh <checkout> -k session:` and `-k event:`. No test may reach the home directory of the person who runs it: `ari hook` writes notices and marks into the state directory of the user.
