---
title: "Port argus to Blood: references between TypeScript files"
pack: "basic"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - argus/native/**
  - argus/src/domain/syntax/**
  - argus/src/domain/review/**
  - argus/src/domain/source/**
depends: []
criteria:
  - id: "AC-1"
    text: "A relative reference means the same file as in the TypeScript argus, and a path is looked for once for each directory and reference, found or not"
    checks: [references, recordings]
  - id: "AC-2"
    text: "A target gets the selection that TypeScript gives at depth 0, 1 and 2, with and without fixtures and with a byte allowance: its source, the related files in their order, the unresolved expressions and the scope text"
    checks: [references, recordings]
  - id: "AC-3"
    text: "The usages of a target and the declarations of a file are those of the TypeScript argus, in the same order"
    checks: [references, recordings]
  - id: "AC-4"
    text: "Each use is followed and each text measured once per project however many targets are selected, and no chain of names, types or modules is too long for the stack"
    checks: [references]
  - id: "AC-5"
    text: "Two versions of a project can share the modules of the files that are the same in both, and each finds its own"
    checks: [references]
  - id: "AC-6"
    text: "Everything ported before still passes, and the Blood code passes the type check and lint with no finding"
    checks: [all, blood]
  - id: "AC-7"
    text: "argus/AGENTS.md says which functions a registry over the languages calls"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  references:
    run: "sh argus/scripts/test.sh -k ts-references:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in typescript-references typescript-modules; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  guides:
    run: "for name in typescript_project typescript_selection typescript_usages typescript_declarations; do grep -q $name argus/AGENTS.md || exit 1; done"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Argus shows a model a target together with the declarations that it rests on, and names the methods that use it. This task ports what the TypeScript language does over the files of a project: the module index, the resolution of names through imports, exports, classes and types, the selection of references with its byte allowance, usages, declarations and the list of expressions that lead nowhere, as `packages/argus/src/languages/typescript` does them.

The targets and symbols of one file were ported by the task before this one.

Out of scope: the registry over the languages, contexts and planning, the GDScript language, commands.

Verify with `sh argus/scripts/test.sh -k ts-references:`; `sh argus/scripts/record.sh <checkout>` compares with TypeScript again.
