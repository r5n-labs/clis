---
title: "Port the plan and the state of an installation to Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope:
  - ariadne/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - argus/**
depends: ["add-the-cases-that-mutations-of-the-memory"]
criteria:
  - id: "AC-1"
    text: "For made-up projects the state of an installation is the same as in TypeScript: settings that are missing or broken, hooks and the AGENTS.md block that are missing, current, outdated or unreadable, hooks of git with and without a manager, files that git tracks, ignores or knows nothing of, also behind links and in submodules, and what ari 0.7 left"
    checks: [installation, recordings]
  - id: "AC-2"
    text: "For states and answers the options, the preselection, the plan with its reasons, the warnings and the refusals are the same as in TypeScript, for every case of the TypeScript tests and for made-up ones"
    checks: [installation, recordings]
  - id: "AC-3"
    text: "The self-check of an installation and the commands that repeat or undo a step are the same as in TypeScript"
    checks: [installation, recordings]
  - id: "AC-4"
    text: "Every test that looks at the home of a user checks first that the home lies inside its own temporary directory, on both sides"
    checks: [installation, homes]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding, every wait goes through the platform, and ariadne/AGENTS.md describes the functions"
    checks: [blood, waits, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  installation:
    run: "sh ariadne/scripts/test.sh -k installation:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/installation-states.txt && test -s ariadne/fixtures/typescript/installation-plans.txt"
    expect: pass
    timeout: 30
  homes:
    run: "grep -q 'require_user_files_inside' ariadne/src/services/install/state_tests.blood && grep -q 'requireOwnHome' ariadne/scripts/reference-install.ts"
    expect: pass
    timeout: 30
  waits:
    run: "bun test ariadne/scripts/waits.test.ts --timeout 30000"
    expect: pass
    timeout: 120
  guides:
    run: "grep -q 'detect_install_state' ariadne/AGENTS.md && grep -q 'plan_install' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The first of three slices of `ari install` in Blood: what an installation knows of a project (`services/install/state.ts`), what it plans (`planner.ts`), the types that both share with the uninstall and with `ari doctor`, the commands that repeat or undo a step (`commands.ts`) and the check at the end (`self-check.ts`). The next slice writes the plan and asks the questions.

The presets of agents, the routing and the search for a program come from `services/agents/` of another lane, and the check of signatures from `services/install/signing.blood` of a third one.

Nothing in this slice writes a file. It reads settings of agents in the home of the user, so no test may reach a real one: each works in a temporary directory with a home of its own and refuses to start otherwise.

Verify with `sh ariadne/scripts/test.sh -k installation:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k installation:`.
