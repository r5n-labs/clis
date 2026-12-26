---
title: "Port argus to Blood: extraction of the TypeScript language"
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
depends: []
criteria:
  - id: "AC-1"
    text: "A literal finds the methods whose strings hold it, each method once and in the order of the project, with the evidence that TypeScript gives"
    checks: [literals, recordings]
  - id: "AC-2"
    text: "A TypeScript or TSX file gives the same targets as in the TypeScript argus, in the same order and with every field the same: ids, owners, lines, source, comments, documentation, declarations, references, calls and strings, also for sources that are not ASCII"
    checks: [extraction, recordings]
  - id: "AC-3"
    text: "The symbols of a file are those of the TypeScript argus: scopes with their bindings, units with their uses, bases and return types, the labels of expressions, imports, exports, star exports and the modules a file refers to"
    checks: [extraction, recordings]
  - id: "AC-4"
    text: "A call of a test runner gives tests, suites and fixtures under the rules of the conventions for bun:test, vitest and jest"
    checks: [extraction, recordings]
  - id: "AC-5"
    text: "A file is searched for kinds of nodes once however many declarations it has, and a source that nests a hundred thousand levels deep is extracted without running out of stack"
    checks: [extraction]
  - id: "AC-6"
    text: "Everything ported before still passes, and the Blood code passes the type check and lint with no finding"
    checks: [all, blood]
  - id: "AC-7"
    text: "argus/AGENTS.md says where the language lives and what later slices call"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  literals:
    run: "sh argus/scripts/test.sh -k literals:"
    expect: pass
    timeout: 900
  extraction:
    run: "sh argus/scripts/test.sh -k typescript:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in literal-usages typescript-files typescript-conventions; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  guides:
    run: "grep -q 'domain/languages/typescript/' argus/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Argus reviews the methods, classes, tests and files of a TypeScript project. This task ports what one file gives on its own: its targets and its symbols, as `packages/argus/src/languages/typescript` extracts them, with the conventions of the test runners, and the index from a literal to the methods that use it.

What a symbol refers to in other files is the next task: the module index, the resolution of names, the selection of references, usages and declarations.

Out of scope: the registry over the languages, contexts and planning, the GDScript language, commands.

Verify with `sh argus/scripts/test.sh -k typescript:` and `-k literals:`; `sh argus/scripts/record.sh <checkout>` compares with TypeScript again.
