---
title: "Port argus to Blood: Godot and translations in reviews"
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
depends: [port-argus-to-blood-the-review-planner, port-argus-to-blood-gdscript-godot-projects-and]
criteria:
  - id: "AC-1"
    text: "Contexts of scripts, scenes, resources, catalogues and their changes are those of TypeScript for every context mode, before and after expansion and under small request limits, with the scenes of a script and the uses of a message in the order of TypeScript"
    checks: [contexts, scan, recordings]
  - id: "AC-2"
    text: "project.godot is read whatever the configuration includes, unless it is excluded; a broken one stops exactly the reviews that TypeScript refuses, with the same message, and no other"
    checks: [contexts, scan, recordings]
  - id: "AC-3"
    text: "Plans of projects with scripts and catalogues have the items, contexts, input hashes and blocked reasons of TypeScript for every preset, and a cache that TypeScript wrote for them answers without one new request"
    checks: [planner, recordings]
  - id: "AC-4"
    text: "A script that is the same in both versions is parsed once, and the indexes for scripts and translations are made once for a run; counters pin this"
    checks: [contexts, scan]
  - id: "AC-5"
    text: "Everything ported before still passes"
    checks: [all, blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  contexts:
    run: "sh argus/scripts/test.sh -k contexts:"
    expect: pass
    timeout: 900
  scan:
    run: "sh argus/scripts/test.sh -k scan:"
    expect: pass
    timeout: 900
  planner:
    run: "sh argus/scripts/test.sh -k planner:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in context-projects context-godot context-translations scan-projects planner-plans planner-presets; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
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
The registry over the languages, the contexts and the planner exist without GDScript, the Godot runtime and the evidence for translations. Their functions are ported and merged. This task connects them, so a review sees every language that TypeScript sees.

Decisions:

- GDScript becomes a member of `SourceKind`; the compiler then names every place that has to know it. Its index lives in `ProjectIndexes` for the whole run, as the others do.
- The scan reads `project.godot` with the sources of both versions. The runtime is made with the project, but a broken `project.godot` is kept as a failure and only raised by a review that needs the scripts, because TypeScript makes the context of a language when it is first asked for. The scenes are known all the same, since the evidence of a scene does not need the autoloads.
- What only translations need is made when the first translation is asked about.
- One index holds the literals of all languages with methods: their uses are put into the order of the project afterwards, and the ids of a project are unique.

Out of scope: the commands.

Verify with `sh argus/scripts/test.sh -k contexts:`; `sh argus/scripts/record.sh <checkout> -k contexts:` compares with TypeScript again.
