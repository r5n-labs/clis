---
title: "Bring the approvals inbox and proposals onto the presence step"
pack: "basic"
scope:
  - packages/ariadne/src/cli.ts
  - packages/ariadne/src/commands/index.ts
  - packages/ariadne/src/commands/approve.ts
  - packages/ariadne/src/commands/approve-inbox.ts
  - packages/ariadne/src/commands/approve-render.ts
  - packages/ariadne/src/commands/propose.ts
  - packages/ariadne/src/services/approvals/digest.ts
  - packages/ariadne/src/services/approvals/inbox.ts
  - packages/ariadne/src/services/approvals/items.ts
  - packages/ariadne/src/services/approvals/proposal-schema.ts
  - packages/ariadne/src/services/approvals/proposals.ts
  - packages/ariadne/tests/cli/approve-inbox*.test.ts
  - packages/ariadne/tests/cli/propose*.test.ts
  - packages/ariadne/tests/cli/approve.test.ts
  - packages/ariadne/tests/cli/approve-terminal.test.ts
  - packages/ariadne/tests/cli/help.test.ts
  - packages/ariadne/tests/services/approvals*.test.ts
  - packages/ariadne/tests/services/presence.test.ts
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
lock:
  - packages/ariadne/src/commands/approve-confirm.ts
  - packages/ariadne/src/commands/approve-screen.ts
  - packages/ariadne/src/services/approvals/displayed.ts
  - packages/ariadne/src/services/approvals/presence-signer.ts
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/src/services/presence/**
  - packages/ariadne/src/services/hooks/**
depends: []
criteria:
  - id: "AC-1"
    text: "Bare 'ari approve' (no id and no mode flag) lists every decision that waits for a person across the worktrees of the repository, exits 0 with and without a terminal, asks for nothing, confirms no presence and writes nothing; with --json stdout holds exactly { items }; InsideRun still refuses it first, and the usage errors of every other form are unchanged"
    checks: [inbox, approve]
  - id: "AC-2"
    text: "Each item that can be decided carries an 8-character code over what the decision would hold; the same state gives the same code from every worktree and any change of what the decision would hold gives a new one; an item that the status rules refuse is listed with its reason and without a code"
    checks: [inbox]
  - id: "AC-3"
    text: "'ari propose <id>' files an answer or a contract reason with an optional base move as an untrusted proposal under the git common directory with a closed schema, withdraws it with --withdraw, applies the status, size, privacy and ref rules as early feedback, writes nothing else, and is allowed inside 'ari run'; the inbox shows the proposed text, binds it into the code, lists a stale proposal as refused and skips an unreadable file with a warning"
    checks: [propose, inbox]
  - id: "AC-4"
    text: "The released decision forms keep their behaviour: 'ari approve <id>', --answer, --contract and --config --revoke confirm through the presence step in the worktree that holds the task, and the locked confirmation, presence, workflow and hook modules are unchanged"
    checks: [approve, presence]
  - id: "AC-5"
    text: "README.md, docs/reference.md, docs/design.md and AGENTS.md describe the inbox and 'ari propose' next to the presence step without a sentence about the typed confirmation of 0.14; help lists propose as primary right after approve, and the command-drift, session-start, agents-block and people-only tests pass"
    checks: [surfaces]
checks:
  inbox:
    run: bun test --parallel=4 packages/ariadne/tests/cli/approve-inbox.test.ts packages/ariadne/tests/cli/approve-inbox-proposals.test.ts packages/ariadne/tests/services/approvals-code.test.ts packages/ariadne/tests/services/approvals-proposals.test.ts --timeout 120000
    expect: pass
    timeout: 1200
  propose:
    run: bun test packages/ariadne/tests/cli/propose.test.ts --timeout 120000
    expect: pass
    timeout: 1200
  approve:
    run: bun test --parallel=4 packages/ariadne/tests/cli/approve.test.ts packages/ariadne/tests/cli/approve-done.test.ts packages/ariadne/tests/cli/approve-terminal.test.ts packages/ariadne/tests/cli/approve-touch-id.test.ts packages/ariadne/tests/cli/approve-key.test.ts packages/ariadne/tests/cli/approve-holder.test.ts --timeout 120000
    expect: pass
    timeout: 1800
  presence:
    run: bun test --parallel=4 packages/ariadne/tests/services/presence.test.ts packages/ariadne/tests/services/presence-key.test.ts packages/ariadne/tests/services/presence-touch-id.test.ts packages/ariadne/tests/cli/presence-terminal.test.ts packages/ariadne/tests/services/approve-displayed.test.ts --timeout 120000
    expect: pass
    timeout: 900
  surfaces:
    run: bun test --parallel=4 packages/ariadne/tests/cli/command-drift.test.ts packages/ariadne/tests/cli/help.test.ts packages/ariadne/tests/cli/agents-block.test.ts packages/ariadne/tests/hooks/session-start.test.ts packages/ariadne/tests/hooks/people-only.test.ts packages/ariadne/tests/cli/run-docs.test.ts --timeout 120000
    expect: pass
    timeout: 1200
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
The read-only approvals inbox (bare `ari approve`) and `ari propose` were written, tested and reviewed on a base that still confirmed decisions by typing the task id. The released presence step (a security key, Touch ID or one key at a terminal, in the worktree that holds the task) has replaced that confirmation since. Bring both features onto the present base so that the next task can record listed items under one confirmation.

Only `packages/ariadne` comes over. The listing stays read-only: it records nothing, asks nothing and prints no command that records an item. The inbox keeps its own copy of the frozen state here; the next task shares it with the confirmation. The confirmation, the presence service, the workflow and the hooks are locked, so a reviewer can check that the released forms behave as before.
