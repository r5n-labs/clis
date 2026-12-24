---
title: "Start ari without loading every command's code"
pack: "autonomous"
priority: "high"
scope:
  - packages/ariadne/src/**
  - packages/ariadne/build.ts
  - packages/ariadne/package.json
  - packages/ariadne/tests/cli/startup-modules.test.ts
  - packages/ariadne/tests/cli/help.test.ts
  - packages/ariadne/tests/cli/suggestions.test.ts
  - tools/builder/index.ts
  - tools/builder/index.test.ts
  - tools/AGENTS.md
  - AGENTS.md
  - README.md
  - packages/ariadne/AGENTS.md
  - packages/ariadne/docs/design.md
lock:
  - packages/ariadne/tests/cli/command-drift.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "`ari --version`, `ari --help`, `ari --help --json` and `ari <command> --help` evaluate no module under `packages/ariadne/src/services/`: a test that runs the CLI from source with a preload which records every module Bun loads asserts that none of these runs loads a services module, and that `ari next` loads the modules of its own handler and not those of `ari run`, `ari install` or `ari review`"
    checks: [startup]
  - id: "AC-2"
    text: "The built `dist/cli.js` is the only executable file of the package and loads the code of a command only when that command runs: `--version` from the built file reads no file of `dist/` other than `dist/cli.js` and the chunks that the command definitions need, the builder writes the shebang only on the entry, counts every output file in the size budget and makes only the entry executable, and `bun pm pack --dry-run` of the package lists every chunk"
    checks: [startup, builder]
  - id: "AC-3"
    text: "Help, `--help --json` and the global help suggestions describe every command, option, positional, example, tier and retired path exactly as before: `ari --help --json` and `ari <command> --help --json` of every command print the same document as before the change"
    checks: [help, drift]
  - id: "AC-4"
    text: "Every command behaves as before: the whole ariadne suite and the builder tests pass, and the locked command drift suite passes unchanged"
    checks: [suite, builder, drift]
  - id: "AC-5"
    text: "The root and tools guides and the README describe a CLI as one executable entry file with lazily loaded chunks beside it and no runtime dependencies, and the ariadne guide says that a command's definition holds only its arguments and help while its handler is loaded when it runs"
    checks: [startup]
checks:
  startup:
    run: bun test packages/ariadne/tests/cli/startup-modules.test.ts --timeout 60000
    expect: pass
    timeout: 600
  help:
    run: bun test packages/ariadne/tests/cli/help.test.ts packages/ariadne/tests/cli/suggestions.test.ts --timeout 60000
    expect: pass
    timeout: 600
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 60000
    expect: pass
    timeout: 600
  builder:
    run: bun test tools/builder/index.test.ts --timeout 60000
    expect: pass
    timeout: 600
  suite:
    run: bun test --parallel --timeout 30000 packages/ariadne/tests
    expect: pass
    timeout: 2400
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
  - bun --filter @r5n/ariadne build
budget:
  attempts: 4
---
`ari --version` takes about 3.7 times as long as Bun alone on a quiet host and up to 6 times on a CI macOS runner, where the builder's 60 ms budget fails at random (49.5 to 55.5 ms measured in recent Build jobs with Bun alone at 7.6 to 9.7 ms). Profiling shows that the time goes to parsing and instantiating the 867 KB bundle, almost all of it command code that `--version` never runs; lazy imports inside one file save only about 7 %, because Bun still parses every module and hoists every function into the one module.

This task makes ari load a command's code only when that command runs: each command definition keeps its name, arguments, help and tier, and its handler is a dynamic import that the build splits into chunks beside `dist/cli.js`. It relaxes the single-file rule of the root guide to one executable entry with lazily loaded chunks and no runtime dependencies, which needs a person's decision before the implement stage.

A reviewer verifies it with `tests/cli/startup-modules.test.ts`, which records the modules a run loads and pins that `--version` and help load no service, with the help and drift suites, which pin that every command is still described exactly as before, and with the whole ariadne suite.
