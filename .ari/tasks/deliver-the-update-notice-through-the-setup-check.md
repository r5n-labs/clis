---
title: "Deliver the update notice through the setup check"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/setup-check/**
  - packages/ariadne/src/services/update/**
  - packages/ariadne/src/services/hooks/session-start.ts
  - packages/ariadne/src/services/suggest.ts
  - packages/ariadne/src/services/doctor/run.ts
  - packages/ariadne/src/services/doctor/update.ts
  - packages/ariadne/src/services/doctor/user-setup.ts
  - packages/ariadne/src/commands/update.ts
  - packages/ariadne/tests/hooks/setup-check*.test.ts
  - packages/ariadne/tests/cli/setup-check*.test.ts
  - packages/ariadne/tests/hooks/session-start.test.ts
  - packages/ariadne/tests/cli/update*.test.ts
  - packages/ariadne/tests/cli/source-guards.test.ts
  - packages/ariadne/tests/cli/suggestions.test.ts
  - packages/ariadne/tests/cli/doctor.test.ts
  - packages/ariadne/tests/cli/doctor-run.test.ts
  - packages/ariadne/tests/cli/command-drift.test.ts
  - packages/ariadne/tests/cli/agents-block.test.ts
  - packages/ariadne/tests/cli/help.test.ts
  - packages/ariadne/tests/helpers/setup-check.ts
  - packages/ariadne/tests/helpers/update.ts
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "In an ari repository a newer release in the update cache is the last problem of the setup check at session start: when it is the only problem the model gets exactly one line \"Setup: Ariadne <latest> is available (this is <current>); ask the person to run 'ari update --apply'.\" between the next action and the rules, and Claude Code, Codex CLI and Gemini CLI also show the person \"ari: Ariadne <latest> is available (this is <current>). Run 'ari update --apply'.\" through systemMessage at most once in 24 hours, recorded in ~/.ari/notices.json under a key that does not name the repository; when another setup problem is found the model gets only that problem's line with \" (1 more: 'ari doctor')\" and never a second Setup line"
    checks: [notice, setup]
  - id: "AC-2"
    text: "A session start in an ari repository still starts the detached refresh when the cache is stale and returns without waiting for it; a repository without .ari, an unattended run (ARI_RUN set), ARI_UPDATE_CHECK=0, NO_UPDATE_NOTIFIER, CI and 'ari update --notify off' give neither the update line nor the notice, and the refresh and the cache behave as before"
    checks: [notice, update]
  - id: "AC-3"
    text: "Bare 'ari' takes its rows from the same setup check and shows at most one user setup row and one update row ('ari update --apply', reason \"Ariadne <latest> is available (this is <current>)\"), from files only; 'ari doctor' reports the update only in its 'ari update' check (warn with the hint 'ari update --apply', or ok when the cached release is not newer), never inside 'user setup', and a newer release alone adds no 'user setup' check"
    checks: [notice, update, reports]
  - id: "AC-4"
    text: "'ari update --apply' continues into the user-scope install exactly when the manifest that 'ari install --scope user' writes exists, read through the install's own manifest path; README, docs/reference.md, docs/design.md and AGENTS.md describe the update notice as the last probe of the setup check, and the command-drift, agents-block, help and source-guard tests pass"
    checks: [update, drift]
checks:
  notice:
    run: bun test packages/ariadne/tests/hooks/setup-check-update.test.ts --timeout 60000
    expect: pass
    timeout: 900
  setup:
    run: bun test packages/ariadne/tests/hooks/setup-check.test.ts packages/ariadne/tests/cli/setup-check-surface.test.ts packages/ariadne/tests/hooks/session-start.test.ts --timeout 60000
    expect: pass
    timeout: 1800
  update:
    run: bun test packages/ariadne/tests/cli/update.test.ts packages/ariadne/tests/cli/update-refresh.test.ts packages/ariadne/tests/cli/update-apply.test.ts packages/ariadne/tests/cli/source-guards.test.ts --timeout 60000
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
The update check (owner decision O10) and the file-only setup check were built on two branches. After the merge they run side by side: the session start prints the setup line and, separately, its own update line with no person notice; bare `ari` adds its own update row; and `ari update --apply` finds the user-scope manifest through a file name of its own.

This task makes the update notice the last probe of the setup check, as the design orders it, so it reaches the model, the person (through systemMessage, at most once a day) and bare `ari` through one path. The session start keeps starting the detached refresh, doctor keeps its fuller `ari update` check, and `--apply` reads the install's own manifest path. A reviewer can verify it with the new `tests/hooks/setup-check-update.test.ts`, which fails on the merged code (two Setup lines, no notice).
