---
title: "Clear the user state in ~/.ari when the last user target goes"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/uninstall/**
  - packages/ariadne/src/services/update/cache.ts
  - packages/ariadne/src/services/update/enabled.ts
  - packages/ariadne/src/services/hooks/notice.ts
  - packages/ariadne/src/services/hooks/user-scope.ts
  - packages/ariadne/src/commands/uninstall*.ts
  - packages/ariadne/tests/cli/uninstall-user-state.test.ts
  - packages/ariadne/tests/cli/uninstall-user.test.ts
  - packages/ariadne/tests/cli/uninstall.test.ts
  - packages/ariadne/tests/cli/install-user.test.ts
  - packages/ariadne/tests/cli/command-drift.test.ts
  - packages/ariadne/tests/cli/agents-block.test.ts
  - packages/ariadne/tests/cli/help.test.ts
  - packages/ariadne/tests/helpers/user-scope.ts
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "When the user-scope uninstall leaves no user target, so that its manifest row is removed, it also removes ~/.ari/update.json, ~/.ari/update.lock, ~/.ari/notices.json and ~/.ari/seen.json and deletes the updates key from ~/.ari/cli-state.json, removing that file when no other key remains; the manifest row's detail names what went (\"with the user state: <files>\"), only what existed, and stays null when there was none; ~/.ari/trust/ and the receipts directory stay"
    checks: [state]
  - id: "AC-2"
    text: "A dry run reports the same rows and details as the real run and changes nothing; an uninstall that leaves a user target (the manifest row restored or absent) and an uninstall without a user install leave all of those files and the updates key untouched"
    checks: [state, pins]
  - id: "AC-3"
    text: "A state file that cannot be removed fails the manifest row with a reason and a hint, keeps ~/.ari/user-install.json so that running the uninstall again retries, and exits 1"
    checks: [state]
  - id: "AC-4"
    text: "docs/reference.md and docs/design.md describe what the user-scope uninstall clears and what it keeps, the kept list names the trust records and the receipts, and the command-drift, agents-block and help tests pass"
    checks: [drift, pins]
checks:
  state:
    run: bun test packages/ariadne/tests/cli/uninstall-user-state.test.ts --timeout 60000
    expect: pass
    timeout: 900
  pins:
    run: bun test packages/ariadne/tests/cli/uninstall-user.test.ts packages/ariadne/tests/cli/uninstall.test.ts packages/ariadne/tests/cli/install-user.test.ts --timeout 60000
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
The feature's design says that the user-scope uninstall, once no user target remains, removes `user-install.json`, `update.json`, `update.lock`, `notices.json` and `seen.json` and deletes the `updates` key from `cli-state.json`, keeping only `~/.ari/trust/`. The user-scope lane removes the manifest only, and the update lane, built beside it, added the cache, its lock and the `updates` key, so after a full user uninstall `~/.ari` still holds the update cache, the shown notices, the liveness record and the notify switch.

This task clears that state together with the manifest, reports it in the manifest row's detail, keeps the trust records and receipts, and retries on the next run when a file cannot be removed. A reviewer can verify it with the new `tests/cli/uninstall-user-state.test.ts`, which fails on the current code.
