---
title: "Port argus to Blood: the run command"
pack: "basic"
priority: "high"
labels: ["blood-port","argus"]
scope:
  - argus/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - argus/native/**
  - argus/viewer/**
  - argus/src/domain/syntax/**
  - argus/src/commands/report/**
depends: [port-argus-to-blood-places-of-a-refreshed]
criteria:
  - id: "AC-1"
    text: "argus run and argus run --dry-run print, exit with and leave below the state directory what TypeScript does, as text and as JSON: open, answered, skipped and blocked checks, follow-up questions, --limit, --follow-up-limit, --only, --base, kept payloads and pruned run reports"
    checks: [command, recordings]
  - id: "AC-2"
    text: "A run that stopped early is resumed with only the requests that are left, and either version resumes a run of the other with the request bodies that the other would send"
    checks: [command, recordings]
  - id: "AC-3"
    text: "A locked cache, a missing or unknown base, missing credentials and a refused request fail with the tag, message, hint and exit code of TypeScript, in its order: the lock comes before the base. The lock is released after each"
    checks: [command, recordings]
  - id: "AC-4"
    text: "A signal in the middle of a run ends argus by that signal, leaves no run.lock and keeps the answers that were saved, and the next run asks for the rest only"
    checks: [command, recordings]
  - id: "AC-5"
    text: "A dry run writes nothing, sends nothing, needs no credentials and does not look at the lock"
    checks: [command, recordings]
  - id: "AC-6"
    text: "Everything ported before still passes"
    checks: [all, blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  command:
    run: "sh argus/scripts/test.sh -k command:"
    expect: pass
    timeout: 1200
  recordings:
    run: "for name in run-answers run-refusals run-signals run-resumed; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
`argus run` in Blood: it joins the parts that are ported already. The command takes its arguments,
locks the cache, scans and plans, asks the model for what the cache does not answer, joins the saved
verdicts, saves the run report and prints its summary. `--dry-run` stops after the plan.

`prepare_review` makes the plan for every command that needs a fresh one; `argus report create` and
`argus report verify` call it later, in a task of their own.

Whole invocations are compared with the TypeScript CLI. Both ask a stand-in on loopback that they
reach as an HTTP proxy, so that the address of the model, which is part of every question's hash, is
the same in each run. While recording, both work in the same directory one after the other, because
its path is part of the hashes too. The recordings keep ids, times and durations masked.
No test reaches a real model or uses a real key.
