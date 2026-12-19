---
title: "Confirm decisions at a terminal by retyping the task id"
pack: "autonomous"
scope:
  - packages/ariadne/src/commands/approve.ts
  - packages/ariadne/src/commands/approve-confirm.ts
  - packages/ariadne/src/commands/trust-mode.ts
  - packages/ariadne/src/commands/shared.ts
  - packages/ariadne/src/domain/visible-text.ts
  - packages/ariadne/tests/cli/approve-terminal.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/tests/memory/helpers.ts
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - AGENTS.md
  - SECURITY.md
  - .ari/designs/confirm-decisions-at-a-terminal-by-retyping-the.md
lock:
  - packages/ariadne/tests/cli/approve.test.ts
  - packages/ariadne/tests/snapshots/auto.test.ts
  - packages/ariadne/tests/cli/install.test.ts
  - packages/ariadne/tests/cli/trust.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "ari approve <id>, ari approve <id> --answer <text>, ari approve <id> --contract --reason <text> and ari approve --config --revoke fail with exit 1 and _tag ApproveNeedsTerminal before they change the record or the trust record, write a knowledge entry or save a snapshot, whenever stdin or stdout is not a terminal, including when they run through sh -c 'env -u ARI_RUN ari approve <id>' inside an unattended run; with ARI_RUN set they still fail first with InsideRun, and usage errors keep exit 2"
    checks: [approve-terminal]
  - id: "AC-2"
    text: "On a terminal the three task modes write to stderr what is about to be decided (the stage and the approver, the question and the answer, or the reason and the base move) with hidden characters escaped, then 'Type the task id to confirm: ', and record the decision only when the line read from stdin is exactly the task id; ari approve --config --revoke writes 'Forget the trust record of <root>.' and 'Type revoke to confirm: ' and forgets the record only when the line is exactly revoke; any other text, an empty line or the end of input fails with exit 1 and _tag ApproveNotConfirmed and records nothing; with --json the prompt stays on stderr and stdout holds only the result document"
    checks: [approve-terminal]
  - id: "AC-3"
    text: "ari approve --config --yes needs no terminal and asks for nothing, and ari approve --config without --yes keeps its current behaviour: it shows the commands, and trusts them only through its existing confirmation on a terminal"
    checks: [approve-terminal, approve-unchanged]
  - id: "AC-4"
    text: "No environment variable, flag or configuration key skips the terminal check or the confirmation; the test helpers run the approve calls of the existing suites in the four modes through a test-only entry under tests/helpers that marks stdin and stdout as terminals and types the task id (or revoke) on stdin, and every existing suite that calls ari approve stays green with unchanged stdout"
    checks: [approve-terminal, approve-unchanged, approve-reviews, approve-runs, approve-memory, approve-verify]
  - id: "AC-5"
    text: "docs/reference.md, docs/design.md, the README and SECURITY.md say that ari approve records a decision or forgets trust only from a terminal after the person types the task id or revoke, that this is a speed bump against agents and scripts rather than authentication, and that signed decisions are what CI can trust; packages/ariadne/AGENTS.md and the root AGENTS.md name this confirmation as the one prompt that deliberately has no flag, with the root file staying under 150 lines; the command drift test passes"
    checks: [approve-terminal, drift]
checks:
  approve-terminal:
    run: bun test packages/ariadne/tests/cli/approve-terminal.test.ts --timeout 30000
    expect: pass
    timeout: 300
  approve-unchanged:
    run: bun test packages/ariadne/tests/cli/approve.test.ts packages/ariadne/tests/cli/trust.test.ts packages/ariadne/tests/cli/design.test.ts packages/ariadne/tests/cli/done-waiting.test.ts packages/ariadne/tests/cli/frozen-gates.test.ts packages/ariadne/tests/cli/verify.test.ts packages/ariadne/tests/cli/workflow.test.ts packages/ariadne/tests/cli/mcp-parity.test.ts packages/ariadne/tests/cli/install.test.ts packages/ariadne/tests/cli/trust-carry.test.ts packages/ariadne/tests/cli/doctor.test.ts packages/ariadne/tests/cli/help.test.ts packages/ariadne/tests/cli/uninstall.test.ts packages/ariadne/tests/hooks/people-only.test.ts --timeout 30000
    expect: pass
    timeout: 1200
  approve-reviews:
    run: bun test packages/ariadne/tests/cli/review-escalate.test.ts packages/ariadne/tests/cli/review-reroll.test.ts packages/ariadne/tests/cli/review-argus.test.ts packages/ariadne/tests/cli/review-argus-verdicts.test.ts --timeout 30000
    expect: pass
    timeout: 900
  approve-runs:
    run: bun test packages/ariadne/tests/cli/run-unattended.test.ts packages/ariadne/tests/cli/run-worktrees.test.ts packages/ariadne/tests/cli/run-notify-trust.test.ts packages/ariadne/tests/cli/run-notify-failures.test.ts packages/ariadne/tests/cli/run-people.test.ts packages/ariadne/tests/cli/run-usage.test.ts packages/ariadne/tests/cli/run-waiting.test.ts packages/ariadne/tests/cli/run-recovery.test.ts packages/ariadne/tests/cli/run-priority.test.ts packages/ariadne/tests/cli/run-outcomes-surface.test.ts packages/ariadne/tests/cli/run-watch-usage.test.ts packages/ariadne/tests/cli/run-integration.test.ts packages/ariadne/tests/cli/workers-surface.test.ts --timeout 30000
    expect: pass
    timeout: 1800
  approve-memory:
    run: bun test packages/ariadne/tests/hooks/waiting.test.ts packages/ariadne/tests/hooks/projects.test.ts packages/ariadne/tests/hooks/memory-events.test.ts packages/ariadne/tests/snapshots/auto.test.ts packages/ariadne/tests/snapshots/restore.test.ts packages/ariadne/tests/snapshots/save.test.ts packages/ariadne/tests/cli/memory-browser-tasks.test.ts packages/ariadne/tests/cli/memory-browser-actions.test.ts packages/ariadne/tests/cli/memory-notes.test.ts packages/ariadne/tests/cli/memory-filters.test.ts packages/ariadne/tests/cli/memory-browser-terminal.test.ts --timeout 30000
    expect: pass
    timeout: 900
  approve-verify:
    run: bun test packages/ariadne/tests/cli/verify-forgery.test.ts packages/ariadne/tests/cli/verify-people.test.ts packages/ariadne/tests/cli/verify-recompute.test.ts --timeout 30000
    expect: pass
    timeout: 1200
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
Only the ARI_RUN check keeps an agent from recording a person's decision, and an agent defeats it with env -u ARI_RUN. This task makes ari approve record a stage approval, an answer or an accepted contract only when stdin and stdout are terminals and the person types the task id back, and forget the trust record (--config --revoke) only when the person types revoke; ari approve --config --yes, which the owner exempted, stays as it is. It is a speed bump, not authentication: a process that fakes a terminal can still pass it, and signed decisions (a later task) are what CI can trust.

Verify inside ARI_RUN=run-1: sh -c 'env -u ARI_RUN ari approve <id>' fails with ApproveNeedsTerminal and the record is unchanged; in a pseudo-terminal, typing the id approves the stage and typing anything else records nothing; ari approve --config --revoke with piped stdio keeps the trust record.
