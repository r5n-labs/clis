---
title: "The notifications of ari run in Blood"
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
depends: []
criteria:
  - id: "AC-1"
    text: "The command of run.notify hears how each task stands that a person has to know about and how the run ended, once each and in the order of TypeScript, and its input, notify.json, notify.log and the report are those of TypeScript"
    checks: [notify]
  - id: "AC-2"
    text: "The command starts only while a person trusts the configuration, asks nobody, gets no variable but the base set and what run.notify.env names, and ends with everything it started after run.notify.timeoutSeconds"
    checks: [notify]
  - id: "AC-3"
    text: "An event that nobody took waits in notify.json, also after a signal, a crash and a damaged file, and the next run sends it again; a signal takes back the end of the run"
    checks: [notify]
  - id: "AC-4"
    text: "What ari run --all does without run.notify, with one worker or several, is what it did before"
    checks: [queue]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  notify:
    run: "sh ariadne/scripts/test.sh -k notify:"
    expect: pass
    timeout: 1800
  queue:
    run: "sh ariadne/scripts/test.sh -k queue: -k worker:"
    expect: pass
    timeout: 1800
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
`services/run-notify/` in Blood: the outbox, the command that tells a person, the notifier of a run and the delivery between two runs. Until now `run_queue` refused a configuration with `run.notify`.

The delivery between two runs has its caller in the watch, which is a part of its own.

An event holds texts that agents wrote. What it holds is what TypeScript gives, so a gap there is reported and not closed here.

No test opens a notification of the system or sends anything out of the machine. The stand-in for the command appends what it hears to a file in the home of the story.

Verify with `sh ariadne/scripts/test.sh -k notify:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k notify:`.
