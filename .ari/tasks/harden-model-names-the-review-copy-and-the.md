---
title: "Harden model names, the review copy and the review recheck"
pack: "autonomous"
scope:
  - packages/ariadne/src/domain/model-name.ts
  - packages/ariadne/src/domain/agents-config.ts
  - packages/ariadne/src/domain/config.ts
  - packages/ariadne/src/services/agent-process.ts
  - packages/ariadne/src/commands/shared.ts
  - packages/ariadne/src/commands/run.ts
  - packages/ariadne/src/commands/review.ts
  - packages/ariadne/src/commands/agents.ts
  - packages/ariadne/src/services/install/answers.ts
  - packages/ariadne/src/commands/install-prompts.ts
  - packages/ariadne/src/services/review/copy.ts
  - packages/ariadne/src/services/review/copy-launchers.ts
  - packages/ariadne/src/services/gates.ts
  - packages/ariadne/tests/domain/model-name.test.ts
  - packages/ariadne/tests/cli/model-names.test.ts
  - packages/ariadne/tests/cli/review-copy-launchers.test.ts
  - packages/ariadne/tests/cli/review-recheck.test.ts
  - packages/ariadne/tests/cli/trust.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
  - .ari/designs/harden-model-names-the-review-copy-and-the.md
lock:
  - packages/ariadne/tests/cli/review-copy.test.ts
  - packages/ariadne/tests/cli/review-copy-opencode.test.ts
  - packages/ariadne/tests/cli/review.test.ts
  - packages/ariadne/tests/services/workflow.test.ts
  - packages/ariadne/tests/services/agent-process.test.ts
  - packages/ariadne/tests/cli/routing.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "A model name must start with a letter or digit, hold only letters, digits and . _ - : / @ + = [ ] #, and be at most 200 characters; .ari/config.json that names another model in a routing string (for example 'claude:--dangerously-skip-permissions'), a routing object, agents.<name>.model or review.model fails to parse with a configuration error naming the path and the rule, so no command or hook reads it"
    checks: [model-unit, model-cli]
  - id: "AC-2"
    text: "ari run --model, ari review --model, ari agents add --model and ari install --task-model or --review-model with such a name exit 2 with a usage error naming the flag, the interactive install asks again with the rule when a typed model breaks it, and agentArgv refuses a model that breaks the rule with Exit tag AgentModelInvalid before any process starts, so neither the modelFlag pair nor a {model} placeholder can turn a model into an option of the agent CLI"
    checks: [model-unit, model-cli, install-model]
  - id: "AC-3"
    text: "The review copy also keeps at the task's base, with the .ari-withheld suffix on the changed version, a changed mise.local.toml, .mise.local.toml, mise.<env>.toml, .mise.<env>.toml, mise.<env>.local.toml, .rtx.toml, .config/mise.toml, .config/mise/config.toml, .config/mise/config.<env>.toml, .config/mise/conf.d/*.toml, .mise/config.toml, mise/config.toml, .nvmrc, .node-version, .python-version, .ruby-version, rust-toolchain, rust-toolchain.toml, .pnpmfile.cjs, .pnpmfile.mjs, pnpm-workspace.yaml, .corepack.env and any file under .yarn/releases or .yarn/plugins, at any depth and in any letter case, and a changed package.json whose packageManager, devEngines or volta differ from the base (or that does not parse on either side); untouched ones stay, and a symbolic link among them carries the suffix"
    checks: [review-copy-launchers, review-copy-unchanged]
  - id: "AC-4"
    text: "The stage evaluator captures the reviewed state before a review or approval gate runs and checks it after the gate and after the stage's last gate: a review.command that changes the working tree fails the review gate with 'the working tree changed while the review ran', also when the review is the stage's last gate, so ari done does not advance; a later gate that changes the tree still fails it with 'the working tree changed while the gates after the review ran', and an unchanged tree passes as before"
    checks: [review-recheck, review-unchanged]
  - id: "AC-5"
    text: "docs/reference.md and docs/design.md state the model name rule, the full list of launcher files the review copy keeps at the base and what it does not cover, and the review recheck; packages/ariadne/AGENTS.md says that the launcher rules live in services/review/copy-launchers.ts; the command drift test passes"
    checks: [review-copy-launchers, drift]
checks:
  model-unit:
    run: bun test packages/ariadne/tests/domain/model-name.test.ts packages/ariadne/tests/services/agent-process.test.ts packages/ariadne/tests/domain/config.test.ts --timeout 30000
    expect: pass
    timeout: 300
  model-cli:
    run: bun test packages/ariadne/tests/cli/model-names.test.ts packages/ariadne/tests/cli/routing.test.ts packages/ariadne/tests/cli/agents.test.ts packages/ariadne/tests/cli/install.test.ts packages/ariadne/tests/cli/trust.test.ts --timeout 30000
    expect: pass
    timeout: 900
  install-model:
    run: bun test packages/ariadne/tests/cli/model-names.test.ts packages/ariadne/tests/cli/install-interactive.test.ts --timeout 30000
    expect: pass
    timeout: 600
  review-copy-launchers:
    run: bun test packages/ariadne/tests/cli/review-copy-launchers.test.ts --timeout 30000
    expect: pass
    timeout: 600
  review-copy-unchanged:
    run: bun test packages/ariadne/tests/cli/review-copy.test.ts packages/ariadne/tests/cli/review-copy-opencode.test.ts --timeout 30000
    expect: pass
    timeout: 900
  review-recheck:
    run: bun test packages/ariadne/tests/cli/review-recheck.test.ts --timeout 30000
    expect: pass
    timeout: 300
  review-unchanged:
    run: bun test packages/ariadne/tests/cli/review.test.ts packages/ariadne/tests/services/workflow.test.ts packages/ariadne/tests/cli/review-escalate.test.ts packages/ariadne/tests/cli/review-argus-verdicts.test.ts packages/ariadne/tests/cli/design.test.ts --timeout 30000
    expect: pass
    timeout: 900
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
Three smaller holes, each confirmed by a reproduction. First, a model name is any non-empty string, so the routing 'claude:--dangerously-skip-permissions' makes ari start claude with that flag, and routing is outside the trust record. Second, the review copy keeps only seven launcher files at the task's base, so a change can plant mise.local.toml, a yarn release or a rust toolchain that the reviewer's tools then run. Third, the review gate's recheck takes the reviewed state after the review ran, so a review.command that rewrites a file still passes.

Verify with the three reproductions: the routing string fails to parse; a review of a change that adds mise.local.toml sees it under the .ari-withheld suffix; and review.command 'echo reviewed >> src/app.txt' makes ari done fail with 'the working tree changed while the review ran'.
