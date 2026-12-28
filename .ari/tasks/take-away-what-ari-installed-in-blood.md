---
title: "Take away what ari installed in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope: ["ariadne/**"]
lock: []
depends: ["install-ari-for-a-user-in-blood"]
criteria:
  - id: "AC-1"
    text: "Whatever a removal asks of the file service outside of its fixture is refused, in Blood and in TypeScript: each operation that changes something, through links, and through paths that go up"
    checks: [guard, guard-typescript]
  - id: "AC-2"
    text: "The plan, the preview and the removal for a user and for a project are those of TypeScript for every choice of agents and kinds, for the state that ari keeps and for the files of ari 0.7"
    checks: [uninstall]
  - id: "AC-3"
    text: "What a person changed, what another program wrote and what lies behind a link out of the scope stays as in TypeScript, and a target that fails keeps its receipt and its place in the manifest"
    checks: [uninstall]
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
    run: bun test ariadne/scripts/own-home.test.ts ariadne/scripts/fence.test.ts
    expect: pass
    timeout: 120
  uninstall:
    run: "sh ariadne/scripts/test.sh -k 'uninstall: '"
    expect: pass
    timeout: 900
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
`ari uninstall` removes files, restores what stood there before ari, and deletes empty directories in the home of a person. On 27 December a test of this code removed a file from a real home. So no removal runs before the fence has a test for every operation of the file service that changes something.

A reviewer compares the stories in `services/uninstall/uninstall_tests.blood` with the four test files `packages/ariadne/tests/cli/uninstall*.test.ts`: each case there has its steps here, and thrown stories follow them.

The command with its questions and texts shares its parts with `ari install` in a project and comes in a task of its own, once that one is closed.
