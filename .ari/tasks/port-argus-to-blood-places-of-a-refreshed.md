---
title: "Port argus to Blood: places of a refreshed plan"
pack: "basic"
priority: "high"
labels: ["blood-port","argus"]
scope:
  - argus/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - argus/native/**
  - argus/viewer/**
  - argus/src/domain/syntax/**
depends: [port-argus-to-blood-godot-and-translations-in]
criteria:
  - id: "AC-1"
    text: "A follow-up question whose context is one that the plan dropped before gets that context as TypeScript does, and a test fails when the planner still knows the old place"
    checks: [planner, recordings]
  - id: "AC-2"
    text: "The same sources at other paths count as new evidence, and a test fails when only the sources are compared"
    checks: [planner]
  - id: "AC-3"
    text: "Everything ported before still passes"
    checks: [all, blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  planner:
    run: "sh argus/scripts/test.sh -k planner:"
    expect: pass
    timeout: 900
  recordings:
    run: test -s argus/fixtures/typescript/planner-shared.txt
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
Breaking the planner on purpose left two rules without a test that notices: the planner forgets the
places of contexts that it drops, and it compares the paths of related sources as well as their text.
Both can matter only in rare plans. The first needs a follow-up that leads back to a context that
another question has just replaced: a question names a file that the deeper lookup finds too, so that
its follow-up has no room left for a scene, and a shorter question still has it.

Tests only. The recorded plans come from TypeScript through `argus/scripts/record.sh`.
