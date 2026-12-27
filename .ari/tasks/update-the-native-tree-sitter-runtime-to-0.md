---
title: "Update the native tree-sitter runtime to 0.27.3"
pack: "basic"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/native/tree-sitter/**
  - argus/native/SHA256SUMS
  - argus/native/regenerate.sh
  - argus/native/README.md
  - argus/THIRD_PARTY_NOTICES.md
  - argus/src/domain/syntax/**
  - argus/fixtures/typescript/**
lock:
  - argus/native/tree-sitter-typescript/**
  - argus/native/tree-sitter-gdscript/**
  - argus/native/tree-sitter-godot-resource/**
  - argus/native/patches/**
  - argus/native/musl/**
  - argus/native/include/**
  - argus/native/syntax.c
  - argus/package.blood
  - packages/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - clikit/**
  - tools/**
  - .github/**
depends:
  - give-the-native-grammars-the-character-classes-of
criteria:
  - id: "AC-1"
    text: "The native runtime is the release of web-tree-sitter that the workspace pins, copied from the pinned archive without a change"
    checks: [version, vendored]
  - id: "AC-2"
    text: "Sources whose syntax error 0.27.2 places elsewhere are refused with the place that the TypeScript Argus names"
    checks: [syntax]
  - id: "AC-3"
    text: "The character classes are still those of the runtime of web-tree-sitter, and the rest of argus works as before"
    checks: [classes, tests, blood]
checks:
  version:
    run: "grep -q '\"web-tree-sitter\": \"0.27.3\"' package.json && grep -q '^RUNTIME=0.27.3$' argus/native/regenerate.sh && grep -q 'tree-sitter 0.27.3 runtime' argus/THIRD_PARTY_NOTICES.md"
    expect: pass
    timeout: 10
  vendored:
    run: sh argus/native/verify.sh
    expect: pass
    timeout: 60
  syntax:
    run: "sh argus/scripts/test.sh -k syntax:"
    expect: pass
    timeout: 900
  classes:
    run: sh argus/scripts/character-classes.sh
    expect: pass
    timeout: 600
  tests:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
The TypeScript Argus moved to web-tree-sitter 0.27.3 (#206), and the native runtime stayed at 0.27.2. Most of the 21 changes to `lib/src` between the two concern parsing with an old tree, which Argus never does. Three also reach a fresh parse: a skipped unrecognised character costs as much as a skipped tree, versions of the parse stack with different states of an external scanner are no longer merged, and a version that shifted a token without width goes on to the next token before the versions are weighed against each other.

They can only be seen in sources with a syntax error. Both releases gave the same trees for 9131 real files. Of 8574 damaged ones they refused the same 6107, but 131 trees differed, and with them the place that `syntax not understood` names in 50. With the text in UTF-16, as web-tree-sitter gets it, 0.27.3 gave the place and the number of nodes of web-tree-sitter in every one of them, and 0.27.2 did not in 97.

Nothing but the runtime changes: the grammars, the patches and the generator stay.
