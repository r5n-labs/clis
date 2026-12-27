---
title: "Close the gaps that the reviews of the approval dialog found"
pack: "basic"
scope:
  - packages/ariadne/build.ts
  - tools/builder/package-budgets.test.ts
  - packages/ariadne/src/commands/approve*.ts
  - packages/ariadne/src/commands/install-presence.ts
  - packages/ariadne/src/services/presence/pinned-key.ts
  - packages/ariadne/tests/**
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
lock:
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/src/services/decisions/**
  - packages/ariadne/src/services/trust/**
  - packages/ariadne/src/services/hooks/**
depends: ["let-agents-start-the-approval-dialog-after-a"]
criteria:
  - id: "AC-1"
    text: "bun run build of ariadne passes again: the recorded size budget is raised to 950 KB in build.ts and in the test that pins the budgets, and the startup and memory budgets stay as they are and hold"
    checks: [build, budgets]
  - id: "AC-2"
    text: "ari install --presence and ari uninstall --presence refuse every other option of the command, also a negated or false one such as --no-signing or --yes=false, with exit 2. When a variable shows that an agent started it, the undo is refused with InstallPresenceForPeople as the setup is, and the permission stays"
    checks: [setup]
  - id: "AC-3"
    text: "The setup screen, SECURITY.md and the reference say exactly what a key press still does while the permission is on: it records no approval, answer or accepted contract, but the question of ari approve --config still trusts commands, as --config --yes does. They name the ways that stay open to an agent that gets past the hook: the undo with the variable removed, and a program of its own"
    checks: [setup, docs]
  - id: "AC-4"
    text: "While the permission is on, the screen of an answer or a contract whose text is not from a proposal says in a 'Written by' row that it was typed into this command, so an agent that ari does not recognise cannot pass its text off as the person's own. Without the permission the screens are unchanged"
    checks: [setup, approve]
  - id: "AC-5"
    text: "When Touch ID or a key press confirms, but the decisions are signed with a security key, the last line of the screen names the touches that follow"
    checks: [approve]
  - id: "AC-6"
    text: "A stage that waits for a changed contract which itself cannot be accepted is no open item: bare ari approve at a terminal shows why and does not fail with ApproveContractFirst. When the commands to trust alone do not fit into the Touch ID dialog, the hint says to leave them out of the batch and how to trust them. Typographic quotation marks inside a quoted text become apostrophes like the plain one"
    checks: [setup, approve]
  - id: "AC-7"
    text: "The docs no longer say that nothing is recorded for any decision after a change when a security key signs each one, that no agent text names ari approve, or that the hook denies it without an exception. The drift, help and docs tests and the whole ariadne suite pass"
    checks: [docs, suite]
checks:
  build:
    run: bun run --filter @r5n/ariadne build
    expect: pass
    timeout: 600
  budgets:
    run: bun test tools/builder/package-budgets.test.ts
    expect: pass
    timeout: 300
  setup:
    run: bun test --parallel=4 packages/ariadne/tests/cli/install-presence.test.ts --timeout 120000
    expect: pass
    timeout: 900
  approve:
    run: bun test --parallel=4 packages/ariadne/tests/cli/approve-accept-key.test.ts packages/ariadne/tests/cli/approve-picker.test.ts packages/ariadne/tests/cli/approve-key.test.ts packages/ariadne/tests/cli/approve-touch-id.test.ts packages/ariadne/tests/services/approve-together.test.ts --timeout 240000
    expect: pass
    timeout: 1800
  docs:
    run: bun test --parallel=4 packages/ariadne/tests/cli/command-drift.test.ts packages/ariadne/tests/cli/run-docs.test.ts packages/ariadne/tests/cli/help.test.ts packages/ariadne/tests/cli/install-surface.test.ts --timeout 120000
    expect: pass
    timeout: 900
  suite:
    run: bun test --parallel --timeout 120000 packages/ariadne/tests
    expect: pass
    timeout: 3600
invariants:
  - bun check
  - bun biome check packages/ariadne tools/builder
  - bun run lint:size
budget:
  attempts: 4
---
The reviews of the previous two tasks passed with minor findings, and the build, which none of their checks runs, exceeds its size budget: the inbox, the proposals, the batch and the setup together add about 40 KB to the bundle.

Most findings are places where a text promises more than the code does. A person decides by these texts, so they must be exact: what a key press still does, who wrote a text, how many touches follow, and what an agent can still do once it is past the hook.

`ari approve --config` and `--config --yes` keep their behaviour, because that is a decision of the person.

Verification: the checks above, with a test for each changed behaviour. No test shows a real Touch ID dialog or needs a real key.
