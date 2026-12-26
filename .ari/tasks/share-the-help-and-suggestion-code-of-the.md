---
title: "Share the help and suggestion code of the Blood CLIs in clikit"
pack: "basic"
priority: "low"
labels: ["blood-port"]
scope:
  - clikit/**
  - hydra/**
  - sisyphus/**
  - docs/blood-layout.md
lock:
  - packages/**
  - atlas/npm/**
  - hydra/npm/**
  - sisyphus/npm/**
depends: ["retire-the-typescript-hydra-and-release-the-blood"]
criteria:
  - id: "AC-1"
    text: "clikit has the edit distance, the close matches, the sentence that names them, the padded rows and the titled sections of a help page once, with tests of their own, and neither hydra nor sisyphus keeps a copy"
    checks: [clikit, copies]
  - id: "AC-2"
    text: "Every help page, suggestion, message and JSON document of hydra and sisyphus is byte for byte what it was: no recording changes"
    checks: [hydra, sisyphus]
  - id: "AC-3"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  clikit:
    run: sh clikit/scripts/test.sh
    expect: pass
    timeout: 900
  copies:
    run: "! git grep -n -E 'fn (edit_distance|close_matches|did_you_mean|did_you_mean_text|pad_to)\\(' -- hydra/src sisyphus/src"
    expect: pass
    timeout: 60
  hydra:
    run: sh hydra/scripts/test.sh
    expect: pass
    timeout: 1800
  sisyphus:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 1800
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
invariants: []
budget:
  attempts: 3
---
hydra and sisyphus each have their own `edit_distance`, `close_matches` and "Did you mean" sentence (`hydra/src/cli/did_you_mean.blood`, `sisyphus/src/cli/tokens.blood`) and build help pages from the same parts (`hydra/src/cli/help.blood`, `sisyphus/src/cli/help.blood`). Both are ports of cli-core, so they say the same in the same words, and argus and ariadne will need them as well.

Move what is equal to clikit and leave in each CLI what reads its own command table: hydra has a parser and a table of its own, sisyphus uses `std.cli`. atlas suggests commands in its own way and is not part of this task.

A reviewer sees that no file below `hydra/fixtures` or `sisyphus/fixtures` changes and that both suites pass.
