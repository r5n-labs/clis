---
title: "Port argus to Blood: GDScript, Godot projects and translation evidence"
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
  - argus/src/domain/source/target.blood
  - argus/src/domain/source/evidence.blood
depends: []
criteria:
  - id: "AC-1"
    text: "A script gives the source file and the targets that TypeScript gives, with every field: classes, methods, tests and the file, their owners, lines, sources, comments, documentation, declarations, references, calls and decoded strings"
    checks: [gdscript, recordings]
  - id: "AC-2"
    text: "The symbols of a script are those of TypeScript: classes with their base, bindings with scope and value, operations, uses and return types; a script or a string that is malformed fails SyntaxNotUnderstood with the same message and place"
    checks: [gdscript, recordings]
  - id: "AC-3"
    text: "Every method, class, test and file of a project is selected as in TypeScript at depth 0, 1 and 2, with and without fixtures and a byte limit: source, related files in their order, unresolved expressions and scope, whatever was selected before"
    checks: [gdscript, recordings]
  - id: "AC-4"
    text: "The callers of a method, the declarations of a script and the literals that a method writes are those of TypeScript, in the same order"
    checks: [gdscript, recordings]
  - id: "AC-5"
    text: "Autoloads, scripts attached to scenes, resources and nodes, instanced scenes and the wiring of the scenes of a script are read from a project as TypeScript reads them"
    checks: [godot, recordings]
  - id: "AC-6"
    text: "A translation gets the evidence of TypeScript: parallel entries of other catalogues, up to three uses of its key with the text around them, and the note that counts them, within the byte allowance"
    checks: [translation, recordings]
  - id: "AC-7"
    text: "Work grows with the project and not with its square: a script is searched once, a method is resolved once for all selections, a class and a file are measured once, and a source that nests a hundred thousand levels deep is read without running out of stack"
    checks: [gdscript, godot, translation]
  - id: "AC-8"
    text: "Everything ported before still passes, and the Blood code passes the type check and lint with no finding"
    checks: [all, blood]
  - id: "AC-9"
    text: "argus/AGENTS.md says which functions the registry and the planner call, and argus/docs/changes-from-ts.md lists every deliberate difference with its reason"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  gdscript:
    run: "sh argus/scripts/test.sh -k gdscript:"
    expect: pass
    timeout: 900
  godot:
    run: "sh argus/scripts/test.sh -k godot:"
    expect: pass
    timeout: 900
  translation:
    run: "sh argus/scripts/test.sh -k translation:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in script-files script-selections godot-projects translation-evidence; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  guides:
    run: "grep -q '## GDScript' argus/AGENTS.md && grep -q '## GDScript' argus/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Argus reviews the scripts of a Godot project with what they rest on: the methods they call, what they inherit, the scenes that attach them and the autoloads they name. This task ports the GDScript language, the links that a Godot project adds and the evidence for translations.

Everything is a plain function over an index that is built once for a project, so that the registry over the languages, which is a later slice, can call it.

Out of scope: that registry, the context builder, the review planner, reports and the commands. Cases that the TypeScript tests put through the context builder are compared at the functions below it.

Verify with `sh argus/scripts/test.sh -k gdscript:`, `-k godot:` and `-k translation:`; `sh argus/scripts/record.sh <checkout>` compares with TypeScript again.
