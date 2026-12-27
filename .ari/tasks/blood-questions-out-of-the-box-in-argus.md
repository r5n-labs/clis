---
title: "Blood questions out of the box in argus"
pack: "basic"
priority: "high"
labels: ["argus"]
scope:
  - argus/**
lock:
  - argus/fixtures/typescript/**
  - argus/fixtures/blood/**
  - argus/src/domain/config/blood_questions.blood
  - .argus/config.json
  - packages/**
  - clikit/**
  - tools/**
depends: []
criteria:
  - id: "AC-1"
    text: "argus init adds the eleven questions about Blood with every preset when a review of the project covers a .blood file, says so in one line and names the command that takes one out; what exclude takes away does not count, and without Blood code the written configuration is byte for byte that of TypeScript"
    checks: [presets, commands]
  - id: "AC-2"
    text: "argus config preset all follows the same rule, adds only the questions that are missing and leaves a changed one as it is"
    checks: [presets, commands]
  - id: "AC-3"
    text: "A configuration that is there asks nothing new. When it reviews Blood code and has none of the eleven questions, argus run --dry-run names the preset in one line; its JSON document is unchanged"
    checks: [presets, commands, plans]
  - id: "AC-4"
    text: "When argus init cannot look for Blood code it writes the configuration and says that it could not look"
    checks: [presets]
  - id: "AC-5"
    text: "Help, the README, the guides and the section of changes say the same, and none says that all leaves the questions out"
    checks: [commands, guides]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  presets:
    run: "sh argus/scripts/test.sh -k preset"
    expect: pass
    timeout: 1200
  commands:
    run: "sh argus/scripts/test.sh -k command: -k cli: -k config: -k suggest:"
    expect: pass
    timeout: 1800
  plans:
    run: "sh argus/scripts/test.sh -k planner: -k report: -k runner:"
    expect: pass
    timeout: 1800
  guides:
    run: "grep -q '^## Changes from 0.9' argus/README.md && grep -q '^## From 0.9 to 0.10' argus/docs/upgrading.md && ! grep -rnE 'which `all` leaves out|`all` does not include' argus/README.md argus/docs"
    expect: pass
    timeout: 30
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Argus has eleven questions about Blood code, and until now a project got them only by `argus config preset blood`. Whoever did not know that command had Blood code reviewed without them.

They are added when a configuration is written, by `argus init` and by `argus config preset all`, and never when one is read: an update must not make a run cost more.

The walk that looks for Blood code is the one of `argus run`, and it stops at the first file. The dry run asks the project that it has read already and walks no second time.

There is no TypeScript to compare the new words with. The recorded courses prove that nothing else changed; `with_blood` in `argus/src/testing/recording_tests.blood` adds the few words of the help.

No model is called. Out of scope: the version, which sisyphus writes from the type of the commit, and the pin of the published argus in the catalog.

Verify with `sh argus/scripts/test.sh -k preset`, or by hand: `argus init` in an empty directory with one `.blood` file, then `argus run --dry-run`.
