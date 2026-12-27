---
title: "Port argus to Blood: Godot resources, gettext catalogues and plain text"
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
    text: "A Godot resource or scene gives the source file, target and references that TypeScript gives, with every field, and the same sections: kind, header, body, attributes, properties, decoded strings and references"
    checks: [resource, recordings]
  - id: "AC-2"
    text: "A resource that is malformed, or whose string holds a malformed escape, fails SyntaxNotUnderstood with the message, place and hint of TypeScript"
    checks: [resource, recordings]
  - id: "AC-3"
    text: "The references of a resource are selected as in TypeScript at depth 0, 1 and 2, with and without a byte limit: whole files, scenes narrowed to their wiring, omissions, files outside the project and the scope"
    checks: [resource, recordings]
  - id: "AC-4"
    text: "The literal usages of a project's resources come in the order of TypeScript, each with the same records, strings and script declarations as evidence, and a file is parsed and searched once however many sections it holds"
    checks: [resource, recordings]
  - id: "AC-5"
    text: "A gettext catalogue gives the translation targets of TypeScript with every field, as gettext-parser reads it: contexts, plurals, continuations, escapes, obsolete entries, headers, line endings and texts that are not ASCII"
    checks: [gettext, recordings]
  - id: "AC-6"
    text: "A catalogue that gettext-parser or the entry ranges refuse fails SyntaxNotUnderstood with the message, line and reason of TypeScript, for written cases and for random ones"
    checks: [gettext, recordings]
  - id: "AC-7"
    text: "Everything ported before still passes, and the Blood code passes the type check and lint with no finding"
    checks: [all, blood]
  - id: "AC-8"
    text: "argus/AGENTS.md says which functions of the formats a caller uses, and argus/docs/changes-from-ts.md lists every deliberate difference with its reason"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  resource:
    run: "sh argus/scripts/test.sh -k resource:"
    expect: pass
    timeout: 900
  gettext:
    run: "sh argus/scripts/test.sh -k gettext:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in resource-files resource-selections gettext-targets; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  guides:
    run: "grep -q '## Formats' argus/AGENTS.md && grep -q '## Formats' argus/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Argus reviews Godot scenes and resources, gettext catalogues and plain text beside source code. This task ports the readers of these formats and the evidence that a resource gives: the files it names and the places where it uses a literal.

The TypeScript catalogue reader uses the npm package gettext-parser 10.0.4. Blood has no such package, so the part of it that Argus relies on is ported and compared with the package itself.

Out of scope: GDScript and what links scripts to scenes, the evidence for translations, the registry over the languages, the context builder and the commands. Those that need the declarations of a script take them from their caller.

Verify with `sh argus/scripts/test.sh -k resource:` and `-k gettext:`; `sh argus/scripts/record.sh <checkout>` compares with TypeScript again.
