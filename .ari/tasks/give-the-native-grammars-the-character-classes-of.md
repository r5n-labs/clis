---
title: "Give the native grammars the character classes of the WebAssembly build"
pack: "basic"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/package.blood
  - argus/native/include/**
  - argus/native/musl/**
  - argus/native/SHA256SUMS
  - argus/native/verify.sh
  - argus/native/regenerate.sh
  - argus/native/README.md
  - argus/THIRD_PARTY_NOTICES.md
  - argus/AGENTS.md
  - argus/scripts/**
  - argus/src/domain/syntax/**
  - argus/fixtures/typescript/**
  - .gitattributes
lock:
  - argus/native/tree-sitter/**
  - argus/native/tree-sitter-typescript/**
  - argus/native/tree-sitter-gdscript/**
  - argus/native/tree-sitter-godot-resource/**
  - argus/native/patches/**
  - argus/native/syntax.c
  - packages/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - clikit/**
  - tools/**
  - .github/**
depends: []
criteria:
  - id: "AC-1"
    text: "`iswspace`, `iswalpha`, `iswalnum` and `iswdigit` answer in the native program as in the WebAssembly runtime of web-tree-sitter for every code point from 0 to 0x10FFFF"
    checks: [classes]
  - id: "AC-2"
    text: "TypeScript, TSX and Godot resources with Unicode white space before a line end and with non-ASCII identifiers after a line break give the trees of web-tree-sitter; every white space character of the table is covered, and so are the characters beside it that are none"
    checks: [syntax]
  - id: "AC-3"
    text: "Every C source that includes <wctype.h> gets the header of argus, on macOS and with the headers of glibc on x64 and arm64, and no other C source of the build does"
    checks: [classes]
  - id: "AC-4"
    text: "No vendored source changes, the copied table is checked against its pinned origin, and the program carries the notice of musl"
    checks: [vendored, notice]
  - id: "AC-5"
    text: "The rest of argus works as before"
    checks: [tests, blood]
checks:
  classes:
    run: sh argus/scripts/character-classes.sh
    expect: pass
    timeout: 600
  syntax:
    run: "sh argus/scripts/test.sh -k syntax:"
    expect: pass
    timeout: 900
  tests:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  vendored:
    run: sh argus/native/verify.sh
    expect: pass
    timeout: 60
  notice:
    run: "grep -q 'Copyright © 2005-2020 Rich Felker, et al.' argus/THIRD_PARTY_NOTICES.md"
    expect: pass
    timeout: 10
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
The scanners of the TypeScript, TSX and Godot resource grammars ask libc whether a character is white space, a letter or a digit. Emscripten's musl answers that from Unicode tables in every locale. The libc of macOS and glibc know only ASCII as long as a program does not call `setlocale`, so the native program refuses sources that the released Argus reads: `let a = 1` with U+3000 before the line end, or an identifier like `iné` on the line after an expression.

Give the build a `wctype.h` of its own in `argus/native/include/`, first in `include_dirs`, with musl's rules and musl's table. The vendored sources stay byte for byte what they are, and every platform answers alike. `setlocale` is no way out: its answers depend on the locales that a machine has, and it changes the whole process.

The table is copied from the Emscripten release that tree-sitter builds its WebAssembly runtime with, and joins `SHA256SUMS`, `verify.sh` and `regenerate.sh` like the other copied files.

The version of the tree-sitter runtime is a separate task.
