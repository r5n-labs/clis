---
title: "Verify a project with the release binary of ariadne"
pack: "basic"
priority: "normal"
labels: ["blood-port", "ariadne", "ci"]
scope:
  - ariadne/scripts/smoke-test.sh
  - ariadne/AGENTS.md
lock:
  - .github/workflows/**
  - packages/**
  - ariadne/src/**
  - ariadne/npm/**
depends: []
criteria:
  - id: "AC-1"
    text: "The smoke test lets the program verify a small git repository twice: a range without a change passes with exit code 0, and a file that no task covers fails with exit code 1 and is named in the document, as the TypeScript ariadne answers"
    checks: [smoke]
  - id: "AC-2"
    text: "The program leaves the project, its git repository and its home as they were"
    checks: [smoke]
checks:
  smoke:
    run: cd ariadne && mkdir -p .build && ~/.blood/bin/blood build -o .build/ari && sh scripts/smoke-test.sh "$PWD/.build/ari"
    expect: pass
    timeout: 900
invariants:
  - bun biome check
budget:
  attempts: 3
---
The smoke test asks the release binary only what it says about itself. `ari verify` is the first command that starts git, reads a repository and decides something, so with it the test shows on every platform, and on Linux x64 on a CPU without AVX, that the binary can do its work and not only start.

The test stays independent of Bun and of the TypeScript ariadne, because it also has to work after the switch. What it expects comes from a comparison of both versions over the same repository, which the report of this task names.
