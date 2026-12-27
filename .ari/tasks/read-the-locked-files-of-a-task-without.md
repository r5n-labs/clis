---
title: "Read the locked files of a task without a search for each"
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
depends: ["report-what-ari-verify-found-in-blood"]
criteria:
  - id: "AC-1"
    text: "Reading a map takes time in proportion to its members, so a task with thousands of locked files is read at once"
    checks: [readers]
  - id: "AC-2"
    text: "A map is refused for the same member with the same words as in TypeScript, a reserved name before its value is read"
    checks: [readers]
  - id: "AC-3"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  readers:
    run: "sh ariadne/scripts/test.sh -k value:"
    expect: pass
    timeout: 1800
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
`ari task` and `ari propose` need two to three times the processor time of the TypeScript program on this repository, whose tasks lock almost two hundred thousand files together. Every other daily command needs less than TypeScript.

`read_map` takes the names of an object and looks each of them up again. An object of Blood's JSON is a list of names beside a list of values, so every lookup walks from the start, and the work grows with the square of the members. TypeScript asks a hash. Walking both lists by place gives the same members in the same order.

The test reads a map with so many members that the search would miss its limit of time by far on any machine.
