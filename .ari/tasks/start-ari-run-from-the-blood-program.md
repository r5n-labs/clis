---
title: "Start ari run from the Blood program"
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
depends: ["every-ready-task-of-ari-run-in-blood"]
criteria:
  - id: "AC-1"
    text: "The help of ari run, its JSON form, and what its options read and refuse are those of TypeScript"
    checks: [program]
  - id: "AC-2"
    text: "ari run, ari run --all and ari run --report of the program itself print, exit with and leave behind what those of TypeScript do, in every story of the queue; ari task, ari done and ari next in these stories are those of the program too"
    checks: [program]
  - id: "AC-3"
    text: "No story can start the program with ari approve, in another home than its own, or with a check for updates"
    checks: [program]
  - id: "AC-4"
    text: "What this version leaves out of ari run is refused by the program and runs nothing"
    checks: [program]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  program:
    run: "sh ariadne/scripts/test.sh -k cli: -k queue:"
    expect: pass
    timeout: 2400
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
`ari run` joins the program: its entry in `cli/commands.blood`, its options in `commands/options.blood` and its outcome in `commands/run.blood`.

Until now the stories of the queue called `.build/helper`, which read the options in a way of its own. They call the program instead, so that each of them also compares the command line. Only the person of a story stays with the helper, because `ari approve` of the program asks the real person at this machine.

The stories themselves and their recordings do not change, except for the recording of the words of a command line, which now throws words at `ari run` too.
