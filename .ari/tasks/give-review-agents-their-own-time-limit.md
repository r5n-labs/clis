---
title: "Give review agents their own time limit"
pack: "autonomous"
scope:
  - packages/ariadne/src/domain/review-limit.ts
  - packages/ariadne/src/domain/config.ts
  - packages/ariadne/src/domain/types.ts
  - packages/ariadne/src/domain/packs.ts
  - packages/ariadne/src/services/gates.ts
  - packages/ariadne/src/services/review/**
  - packages/ariadne/tests/domain/review-limit.test.ts
  - packages/ariadne/tests/cli/review-limit.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - .ari/designs/give-review-agents-their-own-time-limit.md
lock:
  - packages/ariadne/tests/cli/review.test.ts
  - packages/ariadne/tests/cli/frozen-gates.test.ts
  - packages/ariadne/tests/cli/review-argus.test.ts
  - packages/ariadne/tests/cli/run-silent.test.ts
  - packages/ariadne/tests/domain/packs.test.ts
  - packages/ariadne/tests/domain/config.test.ts
  - packages/ariadne/tests/services/trust.test.ts
  - packages/ariadne/tests/cli/command-drift.test.ts
depends: [harden-model-names-the-review-copy-and-the]
criteria:
  - id: "AC-1"
    text: "review.timeoutSeconds is an optional positive number in .ari/config.json (anything else fails with \"review.timeoutSeconds must be a positive number\") and is absent from the parsed configuration unless set; reviewLimit gives a review agent review.timeoutSeconds, else that agent's agents.<name>.timeoutSeconds, else the larger of 1800 and checkTimeoutSeconds, and gives review.command review.timeoutSeconds, else the larger of 1800 and checkTimeoutSeconds, each together with the key that it came from; contract checks, command gates, run.setup, argus and run.turnTimeoutSeconds keep their limits, and in one ari check with checkTimeoutSeconds 1 and review.timeoutSeconds 30 a contract check sleep 2 times out while a review agent stub that sleeps 2 seconds passes the review gate"
    checks: [limit-unit, limit-cli]
  - id: "AC-2"
    text: "With checkTimeoutSeconds 1, a review agent stub that sleeps 2 seconds before it answers pass passes the review gate of ari check and ari review --agent, and review.command \"sleep 2\" passes the review gate; with agents.critic.timeoutSeconds 1 and review.timeoutSeconds 30 the same stub passes"
    checks: [limit-cli]
  - id: "AC-3"
    text: "A review agent that runs past its limit gives no verdict: the review gate's summary is \"the review agent critic gave no verdict\", its details hold \"the review agent did not finish within <n> seconds\" and \"the review limit of <n> seconds comes from <key>; ask a person to raise review.timeoutSeconds in .ari/config.json, which changes neither the frozen gates of started tasks nor the trust record\" with <key> review.timeoutSeconds, agents.critic.timeoutSeconds, checkTimeoutSeconds or the default, ari done reports unavailable and spends no attempt, and ari review --json lists both problems; a review.command that runs past its limit fails the gate as in 0.10, with the same limit line among its details"
    checks: [limit-cli, review-unchanged]
  - id: "AC-4"
    text: "gatesHash leaves review.timeoutSeconds out, so a configuration without it hashes exactly as in 0.10 (the pinned hashes 58665809…, a139206a… and af00a647… are unchanged) and adding, changing or removing it changes neither the gates hash nor the trust digest; after a person trusted the configuration, ari check on a started task with ARI_TRUST_CONFIG=0 accepts adding the key without a contract approval or a new trust grant; the review agent's own agents.<name>.timeoutSeconds stays in both as in 0.10"
    checks: [limit-unit, limit-cli, hash-unchanged]
  - id: "AC-5"
    text: "docs/reference.md (the agent timeoutSeconds row, the review section, the advice under Run configuration and the checkTimeoutSeconds bullet of Tuning ari to a repository), docs/design.md (the gates hash paragraph, step 3 of Review agents, the run configuration paragraph that warns about the review agent's timeoutSeconds, and the review configuration paragraph) and README.md (the run advice and Tuning ari to a repository) document review.timeoutSeconds, its default, its precedence, that it stays outside the gates hash and the trust record, and that an older ari rejects a configuration that holds it, so every copy, CI included, is upgraded first; a test reads them back and the command drift test passes"
    checks: [limit-cli, drift]
checks:
  limit-unit:
    run: bun test packages/ariadne/tests/domain/review-limit.test.ts --timeout 30000
    expect: pass
    timeout: 300
  limit-cli:
    run: bun test packages/ariadne/tests/cli/review-limit.test.ts --timeout 30000
    expect: pass
    timeout: 600
  review-unchanged:
    run: bun test packages/ariadne/tests/cli/review.test.ts packages/ariadne/tests/cli/frozen-gates.test.ts packages/ariadne/tests/cli/review-argus.test.ts packages/ariadne/tests/cli/run-silent.test.ts --timeout 30000
    expect: pass
    timeout: 900
  hash-unchanged:
    run: bun test packages/ariadne/tests/domain/packs.test.ts packages/ariadne/tests/domain/config.test.ts packages/ariadne/tests/services/trust.test.ts --timeout 30000
    expect: pass
    timeout: 300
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
A model review of a contract with detailed criteria takes longer than a check: one design review took 404 seconds by hand and failed five times in a row under the 300-second `checkTimeoutSeconds` that reviews borrow today. A review that times out gives no verdict, so the stage can never pass. The two ways out both cost something. `agents.<name>.timeoutSeconds` on the reviewer changes the frozen gates of every started task. `checkTimeoutSeconds` stretches every contract check. This task gives reviews their own limit: `review.timeoutSeconds`, which defaults to the larger of 1800 seconds and `checkTimeoutSeconds`. It stays outside the gates hash and the trust record, so a person can raise it while tasks are started. A review that runs out of time says which limit stopped it and where that limit comes from, and asks a person to raise it, because an agent may not edit `.ari/config.json`.

Verify with tests/cli/review-limit.test.ts: with `checkTimeoutSeconds` 1, a reviewer stub that sleeps 2 seconds passes, while a contract check `sleep 2` in the same `ari check` still times out. With `review.timeoutSeconds` 1, a stub that sleeps 5 seconds is unavailable with both problems, and `ari done` spends no attempt. tests/domain/review-limit.test.ts and the locked tests/domain/packs.test.ts pin the 0.10 hashes, with and without the key.
