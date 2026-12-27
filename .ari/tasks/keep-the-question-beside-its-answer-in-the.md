---
title: "Keep the question beside its answer in the knowledge"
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
depends: ["the-commands-that-record-a-decision-in-blood"]
criteria:
  - id: "AC-1"
    text: "The decision that a person's answer becomes holds the question and the answer, and its id comes from the words of the question"
    checks: [entry, stories]
  - id: "AC-2"
    text: "The question of an agent gets into the entry without control characters, private data and local knowledge, and an answer that may not be committed is refused as before"
    checks: [entry]
  - id: "AC-3"
    text: "The same answer to the same question of a task never stands twice: an entry that holds only the answer gets the question and keeps its id, and one that holds both stays as it is"
    checks: [entry]
  - id: "AC-4"
    text: "When the record cannot be written, the knowledge is as it was before the answer"
    checks: [entry]
  - id: "AC-5"
    text: "The guides say what the entry holds, that knowledge.maxEntryBytes counts the answer only, and what another answer to the same question does"
    checks: [guides]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  entry:
    run: "sh ariadne/scripts/test.sh -k task-answer:"
    expect: pass
    timeout: 1200
  stories:
    run: "sh ariadne/scripts/test.sh -k task:"
    expect: pass
    timeout: 1800
  guides:
    run: "grep -q 'maxEntryBytes' ariadne/AGENTS.md && grep -q 'maxEntryBytes' ariadne/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---

A wish of the owner: a decision such as "yup" tells nobody what was decided. `ari approve <id> --answer` writes the question into the entry too. TypeScript keeps the old form, so this is a wanted difference: the recorder gives TypeScript the text that Blood writes, and everything else of an answer is still compared.

Verify with `sh ariadne/scripts/test.sh -k task-answer:` and `-k task:`.
