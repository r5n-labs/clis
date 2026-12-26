---
title: "Port argus to Blood: config and state on the real clikit"
pack: "basic"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/**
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
    text: "argus is a member of the workspace beside clikit, atlas and sisyphus, builds on the clikit in this repository, and its sources lie in the folders of docs/blood-layout.md, grouped by topic"
    checks: [blood, member]
  - id: "AC-2"
    text: "Configuration files load, validate, upgrade and save as recorded from TypeScript: the same documents, defaults, messages and hints, the same bytes on disk and the file's own mode kept"
    checks: [config]
  - id: "AC-3"
    text: "The evaluation cache, its journals, the run reports and the fingerprints are the ones TypeScript writes and reads: a cache entry, a journal and a fingerprint recorded from TypeScript are read back by Blood"
    checks: [state, recordings]
  - id: "AC-4"
    text: "A compact state file reaches the disk in pieces of about one MiB and the whole document is never one string in memory; its bytes are those of JSON.stringify with a newline, written atomically with mode 0600"
    checks: [state]
  - id: "AC-5"
    text: "One parse of a configuration reads each bundled question at most once however many questions the file has, and every edit stays under a fixed number of reads"
    checks: [config]
  - id: "AC-6"
    text: "Of many processes that race for a free, a stale or a doubly stale run.lock exactly one holds it and the others are refused as in TypeScript; a live lock that replaced a stale one is never moved, and a lock file whose owner could not be written is not left behind"
    checks: [state]
  - id: "AC-7"
    text: "Everything ported before still passes, and CI runs the argus tests with the other Blood members"
    checks: [all, ci]
  - id: "AC-8"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
  - id: "AC-9"
    text: "argus/AGENTS.md describes the layout, the state rules and the recordings, and argus/docs/changes-from-ts.md lists each difference with its reason"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  member:
    run: "grep -q '\"argus\"' workspace.blood && test -d argus/src/domain/config && test -d argus/src/services/state && test ! -e argus/src/services/state_files.blood"
    expect: pass
    timeout: 30
  config:
    run: "sh argus/scripts/test.sh -k config:"
    expect: pass
    timeout: 900
  state:
    run: "sh argus/scripts/test.sh -k state:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s argus/fixtures/typescript/config-parses.txt && test -s argus/fixtures/typescript/state-files.txt && ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  ci:
    run: "grep -q 'sh argus/scripts/test.sh' .github/workflows/ci.yml && bun test tools/scripts/blood-install.test.ts --timeout 30000"
    expect: pass
    timeout: 300
  guides:
    run: "grep -q '## State' argus/AGENTS.md && grep -q '## Recordings' argus/AGENTS.md && grep -q '## Review state' argus/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The configuration and the review state of Argus were written in Blood on an older branch, against a guess of what clikit would offer. This task puts them on the clikit that atlas and sisyphus use and adds what was left open then: compact state files written in pieces, each bundled question read once per parse, and the run lock proved by processes that race for it.

An existing `.argus` directory must keep working, also while a TypeScript argus still uses it, so the TypeScript sources in `packages/argus` decide every name, message and byte. The syntax engine, git, the language extractors and the command line follow in their own tasks; `argus` answers only `--version` until then.

Verify with `sh argus/scripts/test.sh`. To compare with TypeScript again, run `sh argus/scripts/record.sh <checkout>`; it runs the TypeScript modules in temporary directories, calls no model and reaches no network.
