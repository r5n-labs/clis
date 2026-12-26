---
title: "Port argus to Blood: the syntax engine on tree-sitter's C runtime"
pack: "basic"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/**
  - .gitattributes
  - workspace.blood
  - package.lock
  - docs/blood-layout.md
  - AGENTS.md
  - .github/workflows/ci.yml
  - .github/AGENTS.md
  - tools/AGENTS.md
  - tools/scripts/blood-install.test.ts
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
depends: []
criteria:
  - id: "AC-1"
    text: "argus/native holds the original tree-sitter runtime and the original generated grammars for TypeScript, TSX, GDScript and Godot resources, only the files that the build needs, each with a recorded SHA-256, and a README with every origin, revision, tool version and the steps that give the same bytes again"
    checks: [native, origins]
  - id: "AC-2"
    text: "The licences of the runtime, of each grammar and of the bundled Unicode headers are reproduced in argus/THIRD_PARTY_NOTICES.md, and Git treats the vendored sources as generated and shows no diff of them"
    checks: [notices, attributes]
  - id: "AC-3"
    text: "For sources in each language, also empty, not ASCII, with a byte order mark and deeply nested, the tree has the nodes that web-tree-sitter gives: type, flags, field, parent, UTF-16 offsets, rows and UTF-16 columns, as recorded from TypeScript"
    checks: [syntax, recordings]
  - id: "AC-4"
    text: "A native tree never outlives the call that made it, whatever fails in it, and an incomplete copy, an unknown language, a source that is too long or a missing tree is refused instead of being read"
    checks: [syntax]
  - id: "AC-5"
    text: "A source that a grammar does not accept fails SyntaxNotUnderstood with the message, position and hint recorded from TypeScript"
    checks: [syntax, recordings]
  - id: "AC-6"
    text: "Navigation by parent, children, named children, field, siblings, kind groups, text and first error needs no foreign call and no walk of the whole tree, and one group search per file is counted"
    checks: [syntax]
  - id: "AC-7"
    text: "Everything ported before still passes, and the Blood code passes the type check and lint with no finding"
    checks: [all, blood]
  - id: "AC-8"
    text: "argus/AGENTS.md describes the syntax engine for those who write the extractors, and argus/docs/changes-from-ts.md no longer lists grammars as a gap"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  native:
    run: sh argus/native/verify.sh
    expect: pass
    timeout: 60
  origins:
    run: "grep -q 'f975a621f4e7f532fe322e13c4f79495e0a7b2e7' argus/native/README.md && grep -q '302c1895f54bf74d53a08572f7b26a6614209adc' argus/native/README.md && grep -q 'tree-sitter-gdscript' argus/native/README.md && grep -q '0.27.2' argus/native/README.md && test -x argus/native/regenerate.sh"
    expect: pass
    timeout: 30
  notices:
    run: "for name in 'Max Brunsfeld' 'Preston Knopp' 'Unicode'; do grep -q \"$name\" argus/THIRD_PARTY_NOTICES.md || exit 1; done"
    expect: pass
    timeout: 30
  attributes:
    run: "git check-attr linguist-generated diff -- argus/native/tree-sitter-typescript/tsx/src/parser.c | grep -c -e 'linguist-generated: set' -e 'diff: unset' | grep -qx 2"
    expect: pass
    timeout: 30
  syntax:
    run: "sh argus/scripts/test.sh -k syntax:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s argus/fixtures/typescript/syntax-trees.txt && test -s argus/fixtures/typescript/syntax-errors.txt && ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  guides:
    run: "grep -q '## Syntax' argus/AGENTS.md && ! grep -q 'Blood gaps' argus/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Argus reads source files through tree-sitter. The TypeScript Argus runs its grammars as WebAssembly; Blood compiles C, so the port uses the original C runtime and the same grammars as generated C sources, checked in under `argus/native/`.

One foreign call copies the whole tree into a flat table, and the native tree is freed before anything reads it. The extractors that follow in later tasks navigate that table. web-tree-sitter counts offsets and columns in UTF-16 code units and Blood in UTF-8 bytes, so the table also answers in UTF-16 units: those numbers are part of unit ids, and so of fingerprints and of an existing `.argus` directory.

Out of scope: the extractors themselves, formats without a grammar (gettext), and the command line. `argus` still answers only `--version`.

Verify with `sh argus/scripts/test.sh -k syntax:`. `sh argus/scripts/record.sh <checkout>` compares with web-tree-sitter again, on a list of real files too when `ARGUS_SYNTAX_CORPUS` names one. `sh argus/native/regenerate.sh <empty directory>` downloads the pinned sources, generates the grammars and compares them with the files in the repository.
