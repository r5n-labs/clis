---
title: "Argus command line in Blood: shell, init and config"
pack: "basic"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/**
  - clikit/src/prompt/**
lock:
  - packages/**
  - clikit/src/cli/**
  - atlas/**
  - sisyphus/**
  - argus/native/**
  - argus/src/domain/languages/**
  - argus/src/domain/syntax/**
  - argus/src/domain/review/**
  - argus/src/domain/models/**
  - argus/src/domain/reports/**
  - argus/src/services/models/**
  - argus/src/services/reports/**
depends: []
criteria:
  - id: "AC-1"
    text: "Every help page, every --help --json document and the version are those of the TypeScript argus for every command"
    checks: [cli, recordings]
  - id: "AC-2"
    text: "Unknown, repeated, misplaced and malformed options, unknown and removed commands, missing and surplus arguments end with the message, hint, _tag, stream and exit code of the TypeScript argus, in text and with --json"
    checks: [cli, recordings]
  - id: "AC-3"
    text: "argus init and argus config with preset, question and set write the same files, say the same and refuse the same as the TypeScript argus, for every option, and leave a file they refuse to change as it was"
    checks: [commands, recordings]
  - id: "AC-4"
    text: "At a terminal the questions of argus config lead to the same files as in the TypeScript argus for the same answers, a cancelled question changes nothing, and argus -i runs what the person picks"
    checks: [commands, recordings]
  - id: "AC-5"
    text: "argus run and argus report check their arguments as the TypeScript argus does and then fail with one message that one function gives"
    checks: [commands, recordings]
  - id: "AC-6"
    text: "Everything ported before still passes, and the Blood code passes the type check and lint with no finding"
    checks: [all, blood]
  - id: "AC-7"
    text: "argus/AGENTS.md describes the command line and changes-from-ts.md lists how its text and its questions differ"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  cli:
    run: "sh argus/scripts/test.sh -k cli:"
    expect: pass
    timeout: 900
  commands:
    run: "sh argus/scripts/test.sh -k command:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in cli-help cli-options cli-commands command-init command-config command-questions; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  guides:
    run: "grep -q 'cli/commands.blood' argus/AGENTS.md && grep -q '## Command line' argus/AGENTS.md && grep -q '## Command line' argus/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The Blood argus answers only `--version` so far. This task gives it the command line of `packages/argus`: one table that describes every command with its options, arguments, tier and examples, from which the parser, the help pages and `--help --json` are made; the refusals and exit codes of cli-core; the menu of `argus -i`; and the commands `init`, `config`, `config preset`, `config question` and `config set` with their questions at a terminal, as `packages/argus/src/commands` does them. The configuration services below them are ported already.

`run` and `report create|list|show|export|verify` stand in the table and check their arguments. What comes after that needs the planner and the reports, so one function fails for all of them until those parts are joined.

`clikit/src/prompt` is in the scope for one optional field of `SelectMany`, the choices that are ticked at first, and is changed only if the owner of that library agrees.

Out of scope: the suggestions of the help page beyond `argus init` in a directory without a configuration, model calls, planning, reports.

Verify with `sh argus/scripts/test.sh -k cli:` and `-k command:`; `sh argus/scripts/record.sh <checkout>` runs both programs on the same command lines again.
