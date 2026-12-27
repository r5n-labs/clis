---
title: "Port argus to Blood: projects and contexts"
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
depends: [port-argus-to-blood-html-viewer]
criteria:
  - id: "AC-1"
    text: "A project gives the files, languages, targets, skipped files and modes of TypeScript: one closed match says what reads a file, a selected file whose syntax is not understood is listed with its reason, a base file like that is supplied as text with TypeScript's note, and two targets with one id are refused"
    checks: [scan, recordings]
  - id: "AC-2"
    text: "The context of every target is byte for byte that of TypeScript for each context mode, before and after expansion, with explicit files, small request limits, inherited contracts, fixtures, callers and oversized classes"
    checks: [contexts, recordings]
  - id: "AC-3"
    text: "A changed file is a target that carries the dependencies of both versions, each resolved within its own version"
    checks: [contexts, scan, recordings]
  - id: "AC-4"
    text: "A file that is the same in both versions is parsed once, one index per language and version serves a whole run, a target is selected once for all questions with the same context mode, and counters pin all three"
    checks: [scan, contexts]
  - id: "AC-5"
    text: "Everything ported before still passes"
    checks: [all, blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  scan:
    run: "sh argus/scripts/test.sh -k scan:"
    expect: pass
    timeout: 900
  contexts:
    run: "sh argus/scripts/test.sh -k contexts:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in scan-projects context-projects context-changes context-random; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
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
  attempts: 4
---
A review plan asks questions about targets, and each question comes with a context. This task ports what stands between the files of a project and those contexts: `analysis/AnalysisRegistry.ts`, `services/ProjectAssembler.ts`, `services/ProjectScanner.ts`, `contexts/ContextBuilder.ts`, `contexts/SupportingContext.ts`, `contexts/ChangeContextBuilder.ts` and `reviews/architecture/`.

Decisions:

- The languages and formats are a closed set, so the registry is an enum and a `match` over it, without adapters that register themselves. The checks of TypeScript's registry against duplicate or overlapping adapters have nothing to check here.
- A `Project` is one version of the files with one index per language. The working tree and the base commit are two of them. They share the list of parsed TypeScript modules, so a file that is the same in both is parsed once.
- A target is named by its place, not copied. What a target rests on is selected once per context mode and kept until the next target comes.
- GDScript, the Godot runtime and the evidence for translations are matched in the next task, when their branch is finished. Until then a `.gd` file is text, and no test here uses one.

Out of scope: the planner with its cache, the commands, and GDScript.

Verify with `sh argus/scripts/test.sh -k scan:` and `-k contexts:`; `sh argus/scripts/record.sh <checkout> -k contexts:` compares with TypeScript again.
