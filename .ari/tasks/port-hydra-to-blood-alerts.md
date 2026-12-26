---
title: "Port hydra to Blood: alerts"
pack: "basic"
priority: "high"
labels: ["blood-port", "hydra"]
scope: ["hydra/**"]
lock:
  - packages/hydra/**
  - packages/core/**
  - workspace.blood
depends: ["port-hydra-to-blood-the-supervisor-and-the"]
criteria:
  - id: "AC-1"
    text: "Alerts and digests have the text recorded from TypeScript, also for names, details and lengths that have to be cut or cleaned"
    checks: [alert]
  - id: "AC-2"
    text: "The queue behaves as recorded from TypeScript over whole courses of raised and delivered alerts: one message for each profile and reason in 15 minutes with its repeats counted, ten messages for each sink in 10 minutes and the rest in a digest, retries after 30 seconds doubling to 30 minutes, at most 100 queued for each sink, a sink stopped after a refusal until its settings or its file change, and alerts left for an hour reported through the other sink"
    checks: [alert]
  - id: "AC-3"
    text: "`<home>/alerts/queue.json` is the TypeScript file, with its private modes: each version goes on with a queue the other left, an old or missing file is an empty queue, and a damaged one fails as in TypeScript"
    checks: [alert]
  - id: "AC-4"
    text: "Discord gets the request TypeScript sends, for a webhook and for a bot, and its answers, rate limits and refusals lead to the recorded waits, attempts and results"
    checks: [alert]
  - id: "AC-5"
    text: "The webhook URL and the bot token reach curl through its standard input only. They are in no argument, environment, failure, log, queue file or recording, also when curl itself repeats them, and a file that others can read, a link or a malformed one is refused as in TypeScript"
    checks: [alert, secrets]
  - id: "AC-6"
    text: "The command sink runs its program without a shell, with the text on standard input, HOME and a fixed PATH alone, and a limit of 30 seconds; its failures are those recorded from TypeScript, and a process it leaves behind does not hold Hydra up"
    checks: [alert]
  - id: "AC-7"
    text: "A supervisor pass delivers what it raised and logs a delivery that fails as in TypeScript"
    checks: [alert, supervise]
  - id: "AC-8"
    text: "Everything ported before still passes"
    checks: [all]
  - id: "AC-9"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
  - id: "AC-10"
    text: "hydra/AGENTS.md describes the alerts and the rule for their secrets; hydra/docs/changes-from-ts.md lists each difference with its reason"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  alert:
    run: "sh hydra/scripts/test.sh -k alert:"
    expect: pass
    timeout: 900
  supervise:
    run: "sh hydra/scripts/test.sh -k supervise:"
    expect: pass
    timeout: 900
  secrets:
    run: "test -n \"$(ls hydra/fixtures/typescript/alert-*.txt)\" && ! grep -rEn 'webhooks/[0-9]+/[A-Za-z0-9_-]+|Bot [A-Za-z0-9._-]+|fixture-webhook-token|fixture\\.bot-token' hydra/fixtures/typescript"
    expect: pass
    timeout: 30
  all:
    run: sh hydra/scripts/test.sh
    expect: pass
    timeout: 1800
  guides:
    run: "grep -q '## Alerts' hydra/AGENTS.md && grep -q '## Alerts' hydra/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The supervisor raises alerts about runners; this task delivers them to Discord and to a command, through the queue file that both versions of Hydra share.

`hydra alerts` itself, which shows, sets and tests the sinks, follows with the command line.

Verify with `sh hydra/scripts/test.sh -k alert:`. To compare with TypeScript again, run `sh hydra/scripts/record.sh <checkout> -k alert:`; it posts to a server on the loopback interface with made-up secrets and reaches no other host.
