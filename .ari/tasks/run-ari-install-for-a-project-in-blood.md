---
title: "Run ari install for a project in Blood"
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
depends: ["port-the-plan-and-the-state-of-an"]
criteria:
  - id: "AC-1"
    text: "For made-up projects and command lines ari install writes the same files, prints the same text and the same document and ends with the same exit code as in TypeScript, also with --dry-run and --check"
    checks: [installing, recordings]
  - id: "AC-2"
    text: "A run that stops half way says which files it has already written and which steps it did not run, and the next run finishes the work"
    checks: [installing, recordings]
  - id: "AC-3"
    text: "A person at a terminal is asked the same questions with the same choices and gets the same plan as in TypeScript, and nothing is written before they confirm it or after they give up"
    checks: [installing, recordings]
  - id: "AC-4"
    text: "Every test that installs checks first that the home and the hooks of git lie inside its own temporary directory, on both sides"
    checks: [installing, homes]
  - id: "AC-5"
    text: "The program answers ari install, and its help and its words are the same as in TypeScript"
    checks: [words, command]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding, every wait goes through the platform, and ariadne/AGENTS.md describes the functions"
    checks: [blood, waits, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  installing:
    run: "sh ariadne/scripts/test.sh -k installing:"
    expect: pass
    timeout: 900
  words:
    run: "sh ariadne/scripts/test.sh -k words:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/installation-commands.txt && test -s ariadne/fixtures/typescript/installation-answers.txt"
    expect: pass
    timeout: 30
  homes:
    run: "grep -q 'require_story_inside' ariadne/src/services/install/state_tests.blood && grep -q 'requireOwnHome' ariadne/scripts/reference-install.ts"
    expect: pass
    timeout: 30
  command:
    run: "grep -q 'run_install' ariadne/src/cli/commands.blood"
    expect: pass
    timeout: 30
  waits:
    run: "bun test ariadne/scripts/waits.test.ts --timeout 30000"
    expect: pass
    timeout: 120
  guides:
    run: "grep -q 'execute_plan' ariadne/AGENTS.md && grep -q 'run_install' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
Port `ari install` for a project: `services/install/{answers,setup,apply,resume,report}.ts` and `commands/{install,install-args,install-check,install-prompts,install-render}.ts` of `packages/ariadne`.

The installation at user scope (`--scope user`), the presence of a person (`--presence`) and the uninstall belong to another task, so the first two are refused here with a clear message until that one is merged.

The look of the questions is that of `clikit`, and no sign moves while ari works. `docs/changes-from-ts.md` says so.

A reviewer runs `sh ariadne/scripts/test.sh -k installing:` and reads the stories in `src/commands/install/`. With the TypeScript checkout at hand, `sh ariadne/scripts/record.sh <checkout> -k installing:` compares fresh made-up projects.
