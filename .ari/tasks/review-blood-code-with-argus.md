---
title: "Review Blood code with argus"
pack: "basic"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/**
  - .argus/config.json
  - tools/AGENTS.md
  - tools/scripts/argus-config.test.ts
lock:
  - argus/fixtures/typescript/**
  - argus/fixtures/*.txt
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - hydra/**
depends: []
criteria:
  - id: "AC-1"
    text: "Argus reads .blood files: functions, types, capabilities and tests are targets, each is shown with what it rests on in any file of its namespace, and a changed file rests on what each version of it uses"
    checks: [language]
  - id: "AC-2"
    text: "Work grows with a project and not with its square: a file is searched once, a declaration is followed and measured once whatever selects it, and a source of any depth is read"
    checks: [language]
  - id: "AC-3"
    text: "The preset blood adds eleven questions about Blood and each has a name of its own; all keeps its eight checks, and the words of help, menu and refusals name the new preset"
    checks: [questions]
  - id: "AC-4"
    text: "Each question has a good and a bad example that blood check accepts and in which blood lint finds nothing, and argus asks every question about its own examples"
    checks: [examples, questions]
  - id: "AC-5"
    text: "An update keeps every saved answer: a project that an older argus reviewed plans no request, with and without an include, and a configuration can leave .blood files out"
    checks: [answers]
  - id: "AC-6"
    text: "The review configuration of this repository reads its Blood code, asks the Blood questions about it and plans with nothing blocked, also with the published argus that the catalog pins"
    checks: [config, plan]
  - id: "AC-7"
    text: "Everything that argus did before still passes, the recorded answers of TypeScript are unchanged, and the Blood code passes the type check and lint"
    checks: [all, blood]
  - id: "AC-8"
    text: "The guides describe the language, the preset, what an update asks anew and how to leave Blood out"
    checks: [guides]
checks:
  language:
    run: "sh argus/scripts/test.sh -k blood:"
    expect: pass
    timeout: 900
  questions:
    run: "sh argus/scripts/test.sh -k preset"
    expect: pass
    timeout: 900
  examples:
    run: "cd argus/fixtures/blood && blood check && blood lint"
    expect: pass
    timeout: 300
  answers:
    run: "sh argus/scripts/build-release.sh argus/.build/release/argus && bun argus/scripts/answers-test.ts argus/.build/release/argus"
    expect: pass
    timeout: 900
  config:
    run: "bun test tools/scripts/argus-config.test.ts --timeout 240000"
    expect: pass
    timeout: 600
  plan:
    run: "sh argus/scripts/test.sh -k preset > /dev/null && argus/.build/argus run --dry-run --json --base HEAD --config .argus/config.json | jq -e '.summary.blocked == 0 and ([.results[] | select(.question | startswith(\"blood-\")) | .question] | unique | length) == 11'"
    expect: pass
    timeout: 900
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  blood:
    run: "blood check && blood lint"
    expect: pass
    timeout: 900
  guides:
    run: "grep -q '^### Blood' argus/docs/source-and-context.md && grep -q '^## Blood questions' argus/docs/configuration.md && grep -q '^## From 0.8 to 0.9' argus/docs/upgrading.md && grep -q '^## Changes from 0.8' argus/README.md && grep -q '^## Blood' argus/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
  - sh argus/native/verify.sh
budget:
  attempts: 4
---
Argus reviews Blood code: it reads `.blood` files as a language of their own, and a preset of eleven questions asks for what `blood check` and `blood lint` cannot decide.

The grammar and the language came first, in the commits before this task (`feat(argus): add the grammar of Blood to the syntax engine`, `perf(argus): make the tables of the TypeScript grammars sparse`, `feat(argus): review Blood sources`). This task adds the questions, their examples, the review configuration of this repository, and the proof that an update asks nothing again.

There is no TypeScript to compare with, so the tests state what is expected. The recorded answers of TypeScript stay as they are; `with_blood` in `argus/src/testing/recording_tests.blood` adds the few words that Argus has for Blood besides, and `argus/docs/changes-from-ts.md` lists them.

Out of scope: a run with a model, the version, and the pin of the published argus in the catalog, which moves after the release.

Verify with `sh argus/scripts/test.sh -k blood:` and `-k preset`; `argus/.build/argus run --dry-run --base HEAD --config .argus/config.json` shows what a full review of this repository would ask.
