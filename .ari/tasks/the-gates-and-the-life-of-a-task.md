---
title: "The gates and the life of a task in Blood"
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
depends: ["the-review-copy-and-the-answers-of-argus"]
criteria:
  - id: "AC-1"
    text: "Each kind of gate gives the same result, summary, details and evidence as in TypeScript, and a gate that could not run or was interrupted is never a gate that passed"
    checks: [gates, recordings]
  - id: "AC-2"
    text: "Creating, readying, starting, checking, finishing, blocking, answering, approving, amending and noting a task write the same records, contracts, journal lines and pointers byte for byte as in TypeScript, and refuse with the same messages, hints and tags"
    checks: [tasks, recordings]
  - id: "AC-3"
    text: "A failure in the middle leaves the record and the active pointer as they were, and an interrupted ari records nothing"
    checks: [tasks]
  - id: "AC-4"
    text: "The lists, views and notes of tasks and the documents of the commands are the same as in TypeScript"
    checks: [tasks, documents]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding, and the guide describes the workflow as it is"
    checks: [blood, guides, waits]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  gates:
    run: "sh ariadne/scripts/test.sh -k gate:"
    expect: pass
    timeout: 900
  tasks:
    run: "sh ariadne/scripts/test.sh -k task:"
    expect: pass
    timeout: 900
  documents:
    run: "sh ariadne/scripts/test.sh -k document:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/stage-gates.txt && test -s ariadne/fixtures/typescript/task-stories.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '^## Workflow' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
  waits:
    run: bun test ariadne/scripts
    expect: pass
    timeout: 300
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---

Slice B1b of the port of ari to Blood: `services/{gates,workflow,documents,task-notes,done-amendment}` of `packages/ariadne`, in the shapes that `ariadne/AGENTS.md` agreed on under `## Workflow`.

A record is what every other command and the TypeScript ari read, so whole stories are compared: the same commands run on two equal repositories, one side in each language, and every file under `.ari/` and in the state directory has to be equal afterwards.

`finish_stage` takes its snapshot, and `task-notes` lists snapshots, only once the snapshots are there (A4).
