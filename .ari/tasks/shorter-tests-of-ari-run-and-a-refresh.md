---
title: "Shorter tests of ari run, and a refresh that only warns"
pack: "basic"
labels: ["blood-port", "ariadne"]
scope: ["ariadne/**"]
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - argus/**
depends: ["one-task-of-ari-run-in-blood", "the-update-check-and-update-apply-of-ari"]
criteria:
  - id: "AC-1"
    text: "A story whose git nobody meddles with calls git itself, one that meddles still does so, and no recorded case is lost"
    checks: [stories]
  - id: "AC-2"
    text: "An ari that cannot tell its own path gives the warning of the update check, and only when it has to start one: not when the check is off or its answer is fresh"
    checks: [update]
  - id: "AC-3"
    text: "Half of the thrown texts with front matter or more are accepted, so that the comparison reaches the line that ends it"
    checks: [yaml]
  - id: "AC-4"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  stories:
    run: "sh ariadne/scripts/test.sh -k 'run: what someone else does'"
    expect: pass
    timeout: 900
  update:
    run: "sh ariadne/scripts/test.sh -k update:"
    expect: pass
    timeout: 900
  yaml:
    run: "sh ariadne/scripts/test.sh -k yaml:"
    expect: pass
    timeout: 900
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Three corrections to what is ported already, before the queue of `ari run` builds on it.

The stories of `ari run` take minutes, and CI runs them twice for a task that closes with them. Most of that time goes into git commands: each one passes a shell script that lets a story step in before it, and few stories do. The longest tests also hold stories one after another that could run side by side. No case may be lost: the recordings keep every step that they have.

`start_update_refresh` asks for the path of this ari in the arguments of a `try`, where a failure leaves the function instead of becoming the warning. TypeScript asks for it when it starts the child.

The recording `front-matter-parts` refuses 269 of its 288 texts, nearly all for their first line, so it says little about where front matter ends.

Verify with `sh ariadne/scripts/test.sh -k run:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k run:`.
