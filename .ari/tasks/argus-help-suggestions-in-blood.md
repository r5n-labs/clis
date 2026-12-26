---
title: "Argus help suggestions in Blood"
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
  - argus/src/domain/languages/**
  - argus/src/domain/syntax/**
  - argus/src/domain/review/**
  - argus/src/domain/models/**
  - argus/src/domain/reports/**
  - argus/src/services/models/**
  - argus/src/services/reports/**
depends: []
criteria:
  - id: "AC-1"
    text: "For the same project state argus --help, argus --help --json and argus -i suggest the same commands for the same reasons, in the same order, as the TypeScript argus: without a configuration, with one that cannot be loaded, for every state of run.lock and its reclaim files, for journals, cached answers, the counts of the newest run report, verdict templates, open candidates and missing snapshots"
    checks: [suggest, recordings]
  - id: "AC-2"
    text: "Missing credentials and an invalid endpoint are named by their variable only; no value of a variable reaches the output"
    checks: [suggest, recordings]
  - id: "AC-3"
    text: "The hook reads local files only: it starts no program, writes nothing, passes over state files of more than 2 MiB, and gives the same help twice for the same state"
    checks: [suggest]
  - id: "AC-4"
    text: "Everything ported before still passes, and the Blood code passes the type check and lint with no finding"
    checks: [all, blood]
  - id: "AC-5"
    text: "argus/AGENTS.md says where a suggestion comes from and what the hook may do"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  suggest:
    run: "sh argus/scripts/test.sh -k suggest:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in suggest-state suggest-lock suggest-reviews suggest-endpoints; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  guides:
    run: "grep -q 'cli/suggest.blood' argus/AGENTS.md && grep -q '`suggest:`' argus/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The global help of `packages/argus` suggests at most three commands that fit the project (`packages/argus/src/help/`): `help/state.ts` reads what the state directory holds, `help/suggestions.ts` turns it into rules. The Blood argus only suggests `argus init` so far.

This task ports both files. The state is read beside the state services, through the functions that the cache, the lock, the run reports, the snapshots and the verdict templates have already. The hook must stay cheap, because every global help page waits for it: it reads local files only, none of more than 2 MiB, and starts no process.

The task also closes the gaps that deliberate breaks of the command line code show in the tests of the task before.

Out of scope: planning, model calls, and the commands `run` and `report`.

Verify with `sh argus/scripts/test.sh -k suggest:`; `sh argus/scripts/record.sh <checkout> -k suggest:` runs both programs on the same project states again.
