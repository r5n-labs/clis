---
title: "Compare the recorded contract gates and base before a decision is signed"
pack: "basic"
priority: "high"
scope:
  - packages/ariadne/src/services/approvals/displayed.ts
  - packages/ariadne/src/services/presence/**
  - packages/ariadne/tests/services/approve-displayed.test.ts
  - packages/ariadne/tests/services/presence.test.ts
  - packages/ariadne/tests/cli/approve-touch-id.test.ts
  - packages/ariadne/tests/cli/approve-key.test.ts
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
lock:
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/src/services/decisions/payload.ts
  - packages/ariadne/src/services/decisions/recording.ts
depends: []
criteria:
  - id: "AC-1"
    text: "Before the signing program starts, the signer that `displayedSigner` returns refuses every kind of decision (a stage approval, an answer and an accepted contract) with `ApproveTaskChanged` when the record it is about to sign over names another contract hash, gates hash or base than the record that was shown, and the inner signer is never called; each of the three fields has a test that fails on the previous `displayed.ts` for a stage approval and for an answer"
    checks: [guard]
  - id: "AC-2"
    text: "The guard's tests also cover a changed artifact, a changed scoped test, a moved base of an accepted contract and another stage name"
    checks: [guard]
  - id: "AC-3"
    text: "A cancelled or failed Touch ID dialog and a security key that does not sign or was not touched say that the trust record was kept when they end `--config --revoke`, and that nothing was recorded for every other form"
    checks: [approve, presence]
  - id: "AC-4"
    text: "A decision that nothing changed is still signed and recorded, also for a done task, and the reference and the design notes name the recorded contract, gates and base among what is compared"
    checks: [guard, decisions, approve]
checks:
  guard:
    run: bun test packages/ariadne/tests/services/approve-displayed.test.ts --timeout 120000
    expect: pass
    timeout: 600
  approve:
    run: bun test packages/ariadne/tests/cli/approve-touch-id.test.ts packages/ariadne/tests/cli/approve-key.test.ts packages/ariadne/tests/cli/approve-terminal.test.ts --timeout 120000
    expect: pass
    timeout: 1200
  presence:
    run: bun test packages/ariadne/tests/services/presence.test.ts packages/ariadne/tests/services/presence-key.test.ts packages/ariadne/tests/services/presence-touch-id.test.ts packages/ariadne/tests/cli/presence-terminal.test.ts --timeout 120000
    expect: pass
    timeout: 900
  decisions:
    run: bun test packages/ariadne/tests/cli/decisions-sign.test.ts packages/ariadne/tests/cli/decisions-gate.test.ts packages/ariadne/tests/cli/decisions-verify.test.ts --timeout 120000
    expect: pass
    timeout: 1200
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
A signature under `decisions.signing` names the contract hash, the gates hash and the base in force, so that nobody can weaken a contract after a person's last signed decision. The guard in `services/approvals/displayed.ts` compares what is about to be signed with what the person was shown, but for a stage approval and an answer it compared only the stage, approver, tree and artifacts, or the question and the answer. A process that rewrote both the contract and its record after the screen was drawn could therefore get a person's key to sign a contract that the person had not seen.

The task compares the record under the decision with the record that was shown, once for every kind, and closes two smaller findings of the same review: the message after a cancelled `--revoke`, and four changes that no test covered.

A reviewer runs the `guard` check and looks at `displayedChange`: the three fields must come from `prior`, the record that the signature builds on, for every kind of decision.
