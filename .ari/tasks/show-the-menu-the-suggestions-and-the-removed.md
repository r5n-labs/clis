---
title: "Show the menu the suggestions and the removed commands in the Blood ari"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope: ["ariadne/**"]
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - argus/**
depends: []
criteria:
  - id: "AC-1"
    text: "A removed command ends with exit 2, the tag RetiredCommand and the replacement that TypeScript names, also below another command, behind ari help and with --json, and ari --help --json lists all of them"
    checks: [cli]
  - id: "AC-2"
    text: "The general help names the same at most three commands with the same reasons as TypeScript for the state of a repository, of its home and of the environment, reads no file above the size that TypeScript reads, and starts no program"
    checks: [cli]
  - id: "AC-3"
    text: "The help of the program and of each command has the sections, the order, the columns, the footer about internal commands and the colours of TypeScript in the same places, and no colours where TypeScript prints none"
    checks: [cli]
  - id: "AC-4"
    text: "ari --interactive leads through the commands as TypeScript does, runs what a person picks and comes back to where they were, tells a failure and goes on, and is refused with --json and without a terminal"
    checks: [cli]
  - id: "AC-5"
    text: "A word that is no command is refused as unknown with the suggestions of TypeScript, and a command that this build lacks is still told apart from it"
    checks: [cli]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md and ariadne/docs/changes-from-ts.md describe the help, the suggestions and the menu"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  cli:
    run: "sh ariadne/scripts/test.sh -k 'cli: ' -k 'program: '"
    expect: pass
    timeout: 900
  callers:
    run: "sh ariadne/scripts/test.sh -k 'setup: ' -k 'import: ' -k 'command: ' -k 'doctor: '"
    expect: pass
    timeout: 900
  guides:
    run: "grep -q 'help_suggestions' ariadne/AGENTS.md && grep -q 'RETIRED_COMMANDS' ariadne/AGENTS.md && grep -q 'interactive' ariadne/docs/changes-from-ts.md && grep -q 'Unfinished' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The commands of the Blood ari answer, but the program around them does less than the TypeScript one: it does not know the removed commands, its help has no suggestions and no colours, and it has no menu.

`read_request` reads words and nothing else, so a test can ask it thousands of command lines. The suggestions read files and the menu asks a person, so both stay outside: `read_request` says that the general help or the menu is wanted, and `answered` gives it.

A suggestion must cost nothing and must never fail the help. Whatever cannot be read, is too large or breaks suggests nothing, except a broken configuration or pack, whose message is the suggestion. The caps on sizes and numbers are those of TypeScript.

The row about the report of the last run needs the report of `ari run --all`, which another task ports. It is left out here and stands in "Unfinished".

The menu asks on stderr with the prompts of `clikit`, as in the other CLIs written in Blood. That is a difference from TypeScript, and so are the plain line at its start and its end.

No test may reach the home of a person: a user's part of the suggestions reads the home, so every fixture has one of its own and calls `require_own_home` first.

Compare again with `sh ariadne/scripts/record.sh <checkout> -k cli: -k program:`.
