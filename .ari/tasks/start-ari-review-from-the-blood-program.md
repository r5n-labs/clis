---
title: "Start ari review from the Blood program"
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
depends: ["the-run-of-a-review-in-blood"]
criteria:
  - id: "AC-1"
    text: "The help of ari review, its JSON form, and what its options read and refuse are those of TypeScript"
    checks: [commands]
  - id: "AC-2"
    text: "ari review prints, exits with and leaves behind what it does in TypeScript, as text and with --json: for a verdict of pass and of fail, a question, an answer that is no verdict, a reviewer that fails, that runs out of time and that changes files, and with argus on, off and without an answer"
    checks: [review]
  - id: "AC-3"
    text: "ari review refuses what TypeScript refuses, with the same words, tag and exit code, and starts no reviewer then: no project, no task, a task that has not started, no reviewer, an agent without the role, a configuration that nobody trusts, and options that are blank or exclude each other"
    checks: [review]
  - id: "AC-4"
    text: "What ari tells while a review runs goes to standard error, so standard output holds the answer alone"
    checks: [review]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  review:
    run: "sh ariadne/scripts/test.sh -k 'ari review'"
    expect: pass
    timeout: 1800
  commands:
    run: "sh ariadne/scripts/test.sh -k cli:"
    expect: pass
    timeout: 1800
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
`ari review` has had its service since the review was ported, `review_task` in `services/review/command.blood`, and its document and text in `commands/review.blood`. It had no entry in `ari_commands()`, so the program refused it.

The command joins the program: its entry stands behind `ari verify`, where `ari run` will stand in front of it, and its options are read in `commands/options.blood`. Its stories are command lines that both versions answer, with the reviewers and the argus of the review stories. They start no real agent and no real argus.

A review stores no verdict in TypeScript either: only the gate of `ari done` does.
