---
title: "The types and file formats of ari in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope:
  - ariadne/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - argus/**
depends: ["yaml-front-matter-for-ari-in-blood"]
criteria:
  - id: "AC-1"
    text: "A contract, a configuration, a pack, a record and a knowledge entry are read, checked and refused as in TypeScript, with the same texts, for every case of its tests and for generated ones"
    checks: [formats, recordings]
  - id: "AC-2"
    text: "Every record, contract and knowledge entry of this repository's .ari/ gives the same bytes and hashes as TypeScript, and so do synthetic signed records and records without gatesHash"
    checks: [corpus, records]
  - id: "AC-3"
    text: "The built-in packs are the ones of TypeScript to the character, and the hash of each is pinned"
    checks: [packs]
  - id: "AC-4"
    text: "Every step of a record gives the record that TypeScript gives, an absent optional field stays absent, and a step that the status forbids fails with the same text and hint"
    checks: [records]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md lists the types and functions for the slices that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  formats:
    run: "sh ariadne/scripts/test.sh -k contract: && sh ariadne/scripts/test.sh -k config: && sh ariadne/scripts/test.sh -k knowledge:"
    expect: pass
    timeout: 900
  packs:
    run: "sh ariadne/scripts/test.sh -k pack:"
    expect: pass
    timeout: 900
  records:
    run: "sh ariadne/scripts/test.sh -k record:"
    expect: pass
    timeout: 900
  corpus:
    run: "sh ariadne/scripts/test.sh -k corpus:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/contract-texts.txt && test -s ariadne/fixtures/typescript/config-values.txt && test -s ariadne/fixtures/typescript/record-steps.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '## Formats' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Records, contracts and knowledge entries are covered by hashes and signatures, and a repository written by one version of ari must stay valid for the other. Six slices build on these types.

This task adds the types of `packages/ariadne/src/domain/types.ts` and the formats: contract, configuration, agents, packs, record with its schema, and knowledge. An optional field that is absent stays absent.

Verify with `sh ariadne/scripts/test.sh -k record:` and the other prefixes, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout>`.
