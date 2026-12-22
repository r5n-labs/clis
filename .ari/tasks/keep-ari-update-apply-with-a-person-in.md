---
title: "Keep ari update --apply with a person in the shell hook"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/hooks/shell-policy.ts
  - packages/ariadne/tests/hooks/update-guard.test.ts
  - packages/ariadne/tests/hooks/user-scope-guards.test.ts
  - packages/ariadne/tests/hooks/people-only.test.ts
  - packages/ariadne/tests/hooks/session-start.test.ts
  - packages/ariadne/tests/cli/command-drift.test.ts
  - packages/ariadne/tests/cli/agents-block.test.ts
  - packages/ariadne/tests/cli/help.test.ts
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "The before-shell hook denies 'ari update --apply' (also as ariadne, through a path, bunx, after other flags such as --json, and inside 'bash -lc' or a quoted substitution) wherever it runs, outside every repository and in a governed repository alike, with the reason \"'ari update --apply' replaces the ari that every hook and gate runs, and applies only from a person's terminal; ask a person to run it, and use 'ari update --dry-run' to see the command\""
    checks: [guard]
  - id: "AC-2"
    text: "The before-shell hook still allows 'ari update', 'ari update --json', 'ari update --dry-run', 'ari update -d', 'ari update --apply --dry-run', 'ari update --notify off' and text that only mentions the command (git commit -m, grep) outside every repository, and every existing people-only and user-scope guard keeps its decision and reason"
    checks: [guard, pins]
  - id: "AC-3"
    text: "docs/reference.md (the before-shell row), docs/design.md, AGENTS.md and SECURITY.md name 'ari update --apply' among the commands the shell hook keeps with a person, and the command-drift, agents-block and help tests pass"
    checks: [drift]
checks:
  guard:
    run: bun test packages/ariadne/tests/hooks/update-guard.test.ts --timeout 60000
    expect: pass
    timeout: 900
  pins:
    run: bun test packages/ariadne/tests/hooks/user-scope-guards.test.ts packages/ariadne/tests/hooks/people-only.test.ts packages/ariadne/tests/hooks/session-start.test.ts --timeout 60000
    expect: pass
    timeout: 1800
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts packages/ariadne/tests/cli/agents-block.test.ts packages/ariadne/tests/cli/help.test.ts --timeout 60000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
`ari update --apply` replaces the binary that every hook and gate runs, and then continues into `ari install --scope user`. Owner decision O10 keeps it with a person in a terminal, and the command refuses without one (`UpdateNeedsTerminal`), but the shell hook does not yet deny it to agents, although the feature's design lists it beside `ari install --scope user` and `ari uninstall --scope user` in the machine-wide deny list.

This task adds that rule to `services/hooks/shell-policy.ts`, applied wherever the command runs, with its own reason, and leaves `ari update`, its previews and `--notify` allowed. A reviewer can verify it with the new `tests/hooks/update-guard.test.ts`, which fails on the current code.
