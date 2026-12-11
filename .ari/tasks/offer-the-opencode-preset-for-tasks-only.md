---
title: "Offer the opencode preset for tasks only"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/agents/presets.ts
  - packages/ariadne/src/services/agents/routing-setup.ts
  - packages/ariadne/src/services/install/planner.ts
  - packages/ariadne/tests/cli/agents-opencode*.test.ts
  - packages/ariadne/tests/cli/install-opencode*.test.ts
  - packages/ariadne/tests/cli/review-copy-opencode*.test.ts
  - packages/ariadne/tests/helpers/opencode*.ts
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - SECURITY.md
lock:
  - packages/ariadne/tests/cli/agents.test.ts
  - packages/ariadne/tests/cli/review-copy.test.ts
  - packages/ariadne/tests/cli/install-surface.test.ts
  - packages/ariadne/tests/services/install-planner.test.ts
depends:
  - add-an-opencode-agent-preset
criteria:
  - id: "AC-1"
    text: "The opencode preset has no review command: ari agents add opencode writes only the task command [opencode, run, --standalone, --agent, build, {prompt}] with modelFlag --model and roles [task], and ari agents add opencode --role review or --role both fails with exit 2 and a message that OpenCode has no read-only mode, naming the presets that can review; no configuration byte is written"
    checks: [preset]
  - id: "AC-2"
    text: "ari install --review-agent opencode fails with exit 2 and the same reason before it writes anything, while ari install --task-agent opencode --review-agent claude (or codex or gemini) still writes opencode as the task agent from its preset; an existing hand-written opencode entry with a review role is still accepted, because a person chose its command"
    checks: [install]
  - id: "AC-3"
    text: "The review copy still withholds OpenCode's project configuration, shown by a review through a hand-configured opencode reviewer stub as before"
    checks: [review-copy]
  - id: "AC-4"
    text: "The claude, codex and gemini presets and every other install and review behaviour are unchanged"
    checks: [unchanged, install-unchanged]
  - id: "AC-5"
    text: "docs/reference.md, the README and SECURITY.md state that the opencode preset offers the task role only, because the plan agent was observed writing through its shell tool, its general subagent and a permissive user configuration, and keep the recorded OpenCode observations and the user-level deny rules for anyone who configures OpenCode as a reviewer by hand; they no longer list a preset review command for opencode; the command drift test passes"
    checks: [drift]
checks:
  preset:
    run: bun test packages/ariadne/tests/cli/agents-opencode.test.ts --timeout 30000
    expect: pass
    timeout: 300
  install:
    run: bun test packages/ariadne/tests/cli/install-opencode.test.ts --timeout 30000
    expect: pass
    timeout: 300
  review-copy:
    run: bun test packages/ariadne/tests/cli/review-copy-opencode.test.ts --timeout 30000
    expect: pass
    timeout: 300
  unchanged:
    run: bun test packages/ariadne/tests/cli/agents.test.ts packages/ariadne/tests/cli/review-copy.test.ts --timeout 30000
    expect: pass
    timeout: 600
  install-unchanged:
    run: bun test packages/ariadne/tests/cli/install-surface.test.ts packages/ariadne/tests/services/install-planner.test.ts --timeout 30000
    expect: pass
    timeout: 600
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 3
---
Runs of OpenCode 2.5.1 showed that its `plan` agent, which the opencode preset used as its review command, is not read-only: its shell tool, its `general` subagent and a permissive user-level configuration each wrote files. ari catches writes inside the review copy, but a shell command can write wherever the user can. Every other preset's review command is read-only by construction (a tool allowlist, a read-only sandbox or a plan mode without shell), so ari should not offer OpenCode as a reviewer until it has such a mode.

The preset keeps the task role. A person who still wants OpenCode to review can write the agent entry by hand with the documented deny rules, which ari accepts as their own choice, and the review copy keeps withholding OpenCode's configuration for that case.
