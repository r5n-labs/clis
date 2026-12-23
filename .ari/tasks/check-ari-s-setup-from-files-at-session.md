---
title: "Check ari's setup from files at session start, in plain ari and in doctor"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/setup-check/**
  - packages/ariadne/src/services/hooks/notice.ts
  - packages/ariadne/src/services/hooks/session-start.ts
  - packages/ariadne/src/services/hooks/policy.ts
  - packages/ariadne/src/services/hooks/registry.ts
  - packages/ariadne/src/services/hooks/types.ts
  - packages/ariadne/src/services/hooks/git.ts
  - packages/ariadne/src/services/install/user-manifest.ts
  - packages/ariadne/src/services/suggest.ts
  - packages/ariadne/src/services/doctor/run.ts
  - packages/ariadne/src/services/doctor/user-setup.ts
  - packages/ariadne/tests/hooks/setup-check*.test.ts
  - packages/ariadne/tests/cli/setup-check*.test.ts
  - packages/ariadne/tests/hooks/session-start.test.ts
  - packages/ariadne/tests/hooks/user-scope.test.ts
  - packages/ariadne/tests/cli/suggestions.test.ts
  - packages/ariadne/tests/cli/doctor.test.ts
  - packages/ariadne/tests/cli/doctor-run.test.ts
  - packages/ariadne/tests/cli/hooks.test.ts
  - packages/ariadne/tests/cli/command-drift.test.ts
  - packages/ariadne/tests/cli/agents-block.test.ts
  - packages/ariadne/tests/cli/help.test.ts
  - packages/ariadne/tests/helpers/setup-check.ts
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "A session start in an ari repository with a setup problem gives the model exactly one extra line, after the next action and before the rules: \"Setup: <problem>; ask the person to run '<command>'.\", with \" (N more: 'ari doctor')\" before the full stop when more problems were found. The problems come in this order: the host agent's user hooks missing or outdated while ~/.ari/user-install.json lists the agent ('ari install --scope user'); ari's user skill missing in a place that the host agent reads while the manifest lists that place ('ari install --scope user'); configured commands that need a person's trust ('ari approve --config'); the host agent's project hooks outdated ('ari install --agent <agent> --hooks'); an AGENTS.md block that is present but outdated ('ari install'); git hooks that are half installed, outdated or not executable ('ari install --git-hooks'). With no problem the output is byte for byte what it was before"
    checks: [setup, pins]
  - id: "AC-2"
    text: "For Claude Code, Codex CLI and Gemini CLI a session start with a setup problem also shows the person a notice through systemMessage, beside the model context in hookSpecificOutput.additionalContext; the same notice is shown at most once in 24 hours, as recorded in ~/.ari/notices.json, and the model line stays on every session start; Cursor and Copilot get the model line only and nothing is written to ~/.ari; inside an unattended run (ARI_RUN set) there is neither the line nor the notice"
    checks: [setup]
  - id: "AC-3"
    text: "The setup check reads files only: a session start with setup problems starts exactly as many git processes as one without them; a missing AGENTS.md block, project hooks that are not installed and git hooks that are absent are not problems, nor are half-installed git hooks while .git/config sets core.hooksPath; a probe that cannot read its file gives no problem and never fails the session start"
    checks: [setup, pins]
  - id: "AC-4"
    text: "When ~/.ari/user-install.json lists an agent whose user hooks are missing or outdated, or a skill place whose SKILL.md is missing, bare 'ari' suggests 'ari install --scope user' naming the problem, and 'ari doctor' reports a 'user setup' check, inside and outside a git repository: warn with the problems and the command, ok when everything the manifest lists is in place; without the manifest the suggestions and the doctor report are unchanged"
    checks: [surface, reports]
  - id: "AC-5"
    text: "The probes run from one ordered list in services/setup-check that a later probe (the update notice) joins without touching the session start, the suggestions or doctor; README, docs/reference.md, docs/design.md and AGENTS.md describe the setup line, the notice, its 24 hour limit and ~/.ari/notices.json, and the command-drift, agents-block and help tests pass"
    checks: [drift]
checks:
  setup:
    run: bun test packages/ariadne/tests/hooks/setup-check.test.ts --timeout 60000
    expect: pass
    timeout: 900
  surface:
    run: bun test packages/ariadne/tests/cli/setup-check-surface.test.ts --timeout 60000
    expect: pass
    timeout: 900
  pins:
    run: bun test packages/ariadne/tests/hooks/session-start.test.ts packages/ariadne/tests/hooks/user-scope.test.ts packages/ariadne/tests/cli/hooks.test.ts --timeout 60000
    expect: pass
    timeout: 1800
  reports:
    run: bun test packages/ariadne/tests/cli/suggestions.test.ts packages/ariadne/tests/cli/doctor.test.ts packages/ariadne/tests/cli/doctor-run.test.ts --timeout 60000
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
Owner decision O9 keeps the user hooks to the session start event, which carries the brief, a setup self-check and, later, the update notice. Today nothing tells an agent or a person that ari's own setup has drifted: user hooks that a newer ari would write differently, a user skill that went missing, untrusted configured commands, outdated project hooks, an outdated AGENTS.md block or half-installed git hooks.

This task adds a file-only setup check in `services/setup-check/`, an ordered list of probes that never start a process or reach the network, and delivers its result where ari is in use: one `Setup:` line for the model at session start in an ari repository, a person notice through `systemMessage` for the agents that have one (at most once a day per notice), one row in bare `ari`, and a `user setup` check in `ari doctor`. The update check, built on another branch, joins as the last probe.

A reviewer verifies it with the checks, and by pointing `HOME` at a scratch directory, writing `~/.ari/user-install.json` that lists `claude`, and running `ari hook claude session-start` in an ari repository, then bare `ari` and `ari doctor`.
