---
title: "Tell what changed for people who update to the Blood ariadne"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope: ["ariadne/docs/changes-from-ts.md", "ariadne/AGENTS.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "The list of differences no longer says that commands are missing: a command that this build still lacks stands under Unfinished in ariadne/AGENTS.md, because it is no deliberate difference"
    checks: [commands, unfinished]
  - id: "AC-2"
    text: "The list says that questions, menus and the memory browser need a terminal on stderr too, and what a command does without one"
    checks: [streams]
  - id: "AC-3"
    text: "ariadne/AGENTS.md names the budget of the release program and where it is enforced, without a size measured on an earlier state"
    checks: [size]
checks:
  commands:
    run: "! grep -q 'the commands arrive with later slices' ariadne/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
  unfinished:
    run: "grep -q '^## Unfinished' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
  streams:
    run: "grep -q 'need a terminal on stdin and stdout | on stderr as well' ariadne/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
  size:
    run: "! grep -q 'holds only its help so far' ariadne/AGENTS.md && grep -q 'release.conf' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
budget:
  attempts: 3
---
Documents only. Whoever has ari 0.18.2 and updates reads `ariadne/docs/changes-from-ts.md` for what is different on purpose. One row there still speaks of the port while it was under way, and one difference is missing.

The difference: TypeScript asks when stdin and stdout are terminals (`isInteractive` in `packages/core/src/runtime.ts`). `clikit` draws its questions on stderr and therefore asks for a terminal there as well (`attended` in `clikit/src/prompt/console.blood`). To see it, run `ari memory --browse 2>file` at a terminal: it refuses with exit 2.

The other documents that ship (`README.md`, `reference.md`, `design.md`, `agents-user-scope.md`, `upgrading.md`) belong to the packaging lane, which gets its findings as a list.
