---
title: "Add an OpenCode agent preset"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/agents/presets.ts
  - packages/ariadne/src/services/install/planner.ts
  - packages/ariadne/src/services/review/copy.ts
  - packages/ariadne/tests/cli/agents-opencode*.test.ts
  - packages/ariadne/tests/cli/review-copy-opencode*.test.ts
  - packages/ariadne/tests/cli/install-opencode*.test.ts
  - packages/ariadne/tests/helpers/opencode*.ts
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - SECURITY.md
lock:
  - packages/ariadne/tests/cli/review-copy.test.ts
  - packages/ariadne/tests/cli/agents.test.ts
  - packages/ariadne/tests/cli/install-surface.test.ts
  - packages/ariadne/tests/services/install-planner.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "ari agents add opencode writes a task command [opencode, run, --standalone, --agent, build, {prompt}], a review command [opencode, run, --standalone, --agent, plan, {prompt}] and modelFlag --model, for the roles task, review and both, and neither command carries --auto or any other permission-bypass flag; a stub opencode that echoes its argv shows the model flag and value after the message exactly as agentArgv builds them"
    checks: [preset]
  - id: "AC-2"
    text: "ari install --task-agent opencode and --review-agent opencode are accepted, because the install planner derives its preset names from AGENT_PRESETS instead of a fixed list; the install agent list (hook adapters) is unchanged"
    checks: [install, install-unchanged]
  - id: "AC-3"
    text: "The review copy withholds OpenCode's project configuration (opencode.json, opencode.jsonc and the .opencode directory, at any depth and whatever their case) under the .ari-withheld suffix, and a stub opencode review run in the copy sees none of them under their own names"
    checks: [review-copy]
  - id: "AC-4"
    text: "The existing preset, install and review copy behaviour is unchanged"
    checks: [unchanged, install-unchanged]
  - id: "AC-5"
    text: "docs/reference.md (presets, agent configuration and what the review copy holds), the README and SECURITY.md name OpenCode beside Claude Code, Codex CLI and Gemini CLI and record the verified OpenCode version and the observed facts: that the plan agent cannot write in the copy even with a permissive user configuration or a subagent, that ~/.opencode/plan stays writable outside the copy, that headless permission asks are refused, where --model lands, whether --standalone keeps every process in ari's process group, that a project which wants OpenCode to edit without asking configures permissions in opencode.json itself, and that OPENCODE_CONFIG or OPENCODE_CONFIG_DIR passed through inheritEnv can re-expose configuration; the command drift test passes"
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
ari ships agent presets for Claude Code, Codex CLI and Gemini CLI. OpenCode is an open-source agent CLI with a headless `opencode run` mode and a built-in `plan` agent, so it fits both roles. Adding it means a preset with least-privilege flags, a planner that accepts it, and, because a reviewer must not take its configuration from the change under review, withholding OpenCode's project configuration in the review copy.

Verify with `ari agents add opencode --role both` in a fixture, `ari install --task-agent opencode --dry-run`, and a review run through a stub `opencode` that lists the files it can see and echoes its argv. The OpenCode facts in the docs come from runs of the real CLI recorded in the implementation stage.
