---
title: "Keep review agents' sessions off the update check and document the dist-tags request"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/review/run.ts
  - packages/ariadne/tests/cli/review.test.ts
  - SECURITY.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
lock:
  - packages/ariadne/src/services/agent-process.ts
  - packages/ariadne/src/services/update/enabled.ts
  - packages/ariadne/tests/cli/run-notify-docs.test.ts
  - packages/ariadne/tests/cli/import-surface.test.ts
  - packages/ariadne/tests/cli/workers-surface.test.ts
  - packages/ariadne/tests/cli/run-ledger-docs.test.ts
  - packages/ariadne/tests/cli/run-docs.test.ts
depends: [cached-update-check-ari-update-and-ari-update]
criteria:
  - id: "AC-1"
    text: "A review agent gets ARI_UPDATE_CHECK=0 in its environment, both with the base set and with inheritEnv true, also when ari itself runs with ARI_UPDATE_CHECK=1; the review test that dumps the reviewer's environment fails on the previous behaviour"
    checks: [review]
  - id: "AC-2"
    text: "A review agent that runs 'ari update --json' in its copy, while ari runs with the check enabled against a fake registry on 127.0.0.1, gets a reason that names ARI_UPDATE_CHECK=0 and the fake sees no request; the review still passes because nothing in the copy changed"
    checks: [review]
  - id: "AC-3"
    text: "SECURITY.md no longer says that Ariadne opens no network connection of its own; its 'What leaves the machine' section names the dist-tags request of the update check, what it sends and does not send, when it runs, that review agents and unattended runs never make it, and the switches that turn it off"
    checks: [security, docs]
  - id: "AC-4"
    text: "docs/reference.md and docs/design.md say that review agents run with ARI_UPDATE_CHECK=0, and the documentation tests that pin SECURITY.md pass"
    checks: [docs]
checks:
  review:
    run: bun test packages/ariadne/tests/cli/review.test.ts --timeout 60000
    expect: pass
    timeout: 900
  security:
    run: "grep -q 'dist-tags' SECURITY.md && grep -q 'ARI_UPDATE_CHECK=0' SECURITY.md && ! grep -q 'opens no network connection of its own' SECURITY.md"
    expect: pass
    timeout: 30
  docs:
    run: bun test packages/ariadne/tests/cli/run-notify-docs.test.ts packages/ariadne/tests/cli/import-surface.test.ts packages/ariadne/tests/cli/workers-surface.test.ts packages/ariadne/tests/cli/run-ledger-docs.test.ts packages/ariadne/tests/cli/run-docs.test.ts packages/ariadne/tests/cli/command-drift.test.ts --timeout 60000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 3
---
The update check of the previous task runs at session start in every repository with `.ari/`. A review agent works in a copy that holds `.ari/`, so once user-scope hooks exist its session start would refresh the person's update cache over the network and put a notice that asks for a person into a reviewer's context. Task agents inside `ari run` are already quiet through `ARI_RUN`, which review agents never get. Review agents therefore run with `ARI_UPDATE_CHECK=0`, whichever way their environment is built.

The previous task also made a sentence of `SECURITY.md` false: Ariadne now sends one request of its own. "What leaves the machine" must say what that request is, when it runs, and how to switch it off.

Deviation from the follow-up note of the previous task: the base set of `minimalEnvironment` stays unchanged. Passing `CI` to every agent and notify command would change how agent CLIs behave, and the only sessions that need quieting are review agents', which this task covers directly.

A reviewer verifies it with the checks and by reading `reviewEnvironment` in `services/review/run.ts`.
