---
title: "Sisyphus reads extended groups in glob patterns"
pack: "basic"
priority: "critical"
labels: ["sisyphus"]
scope:
  - sisyphus/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - hydra/**
  - sisyphus/npm/**
criteria:
  - id: "AC-1"
    text: "A workspace pattern with !(..), @(..), +(..), ?(..) or *(..) finds the packages that the TypeScript sisyphus found with Bun.Glob, and an exclusion with one leaves out the packages that it left out"
    checks: [workspace, recordings]
  - id: "AC-2"
    text: "Every other place that reads a pattern decides like Bun.Glob too: ignore, release.build.outputs and the prebuilt outputs of a release unit, also with a leading !, escapes and dots"
    checks: [patterns, recordings]
  - id: "AC-3"
    text: "sis check --json gives what the TypeScript sisyphus gives over fixture workspaces whose patterns hold such groups"
    checks: [workspace, recordings]
  - id: "AC-4"
    text: "A pattern does not take exponential time on a path that it nearly matches; a test counts the steps"
    checks: [patterns]
  - id: "AC-5"
    text: "Where a pattern still decides differently from TypeScript, docs/changes-from-ts.md says so, and everything else still passes"
    checks: [docs, blood, all]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  workspace:
    run: "sh sisyphus/scripts/test.sh -k workspace:"
    expect: pass
    timeout: 900
  patterns:
    run: "sh sisyphus/scripts/test.sh -k glob:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in glob-matches glob-scans check-extended-groups; do test -s sisyphus/fixtures/typescript/$name.txt || exit 1; done"
    expect: pass
    timeout: 30
  docs:
    run: "grep -q 'Bun.Glob' sisyphus/docs/changes-from-ts.md && grep -q '`glob:`' sisyphus/AGENTS.md"
    expect: pass
    timeout: 30
  all:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 3600
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
The native sisyphus knows `*`, `**`, `?`, `[..]` and `{..}`, but not the extended groups that `Bun.Glob`
reads too, nor a leading `!` outside `workspaces`. It takes them for plain text and says nothing: the
exclusion `!packages/@(skip)` leaves the package in, so a release could publish it, and
`packages/!(skip)` finds no package at all.

The TypeScript sisyphus used `Bun.Glob` everywhere, in two ways. `match` decided exclusions, `ignore` and
build outputs. `scanSync` found the packages, and reads a pattern differently: it cuts it at every `/`,
matches each part against one name, follows a link only where the part is plain text, and passes names with
a leading dot by unless the part starts with one.

The matcher is the one of argus, where it was compared with `Bun.Glob` over millions of random pairs. It is
copied, not shared, so that this fix stays small.
