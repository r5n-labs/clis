---
title: "Port argus to Blood: calls to decision models"
pack: "basic"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - argus/native/**
  - argus/src/domain/syntax/**
  - argus/src/domain/source/**
  - argus/src/domain/review/**
depends: []
criteria:
  - id: "AC-1"
    text: "The variables of a model give the same endpoint, endpoint identity, missing credentials and failures as in TypeScript, and no message repeats the value of a URL or a key"
    checks: [models, recordings]
  - id: "AC-2"
    text: "A request body is byte for byte the one of TypeScript, and an answer is accepted or refused as TypeScript does it, with the same cause, for each provider"
    checks: [models, recordings]
  - id: "AC-3"
    text: "Requests start at the times at which the TypeScript scheduler starts them, for random sizes, answers and pauses, and a failure is retried, delayed and reported with the message, hint and tag of TypeScript, Retry-After included"
    checks: [models, recordings]
  - id: "AC-4"
    text: "A request goes through a curl child process: a made-up key is found on its standard input and nowhere else, neither in arguments, environments, output, errors nor any file; redirects are refused, TLS is verified, and proxies are chosen as Bun chooses them"
    checks: [models]
  - id: "AC-5"
    text: "Several requests run at a time in one loop, and an answer that stalls, ends early, is too large or is no HTTP at all ends as a failure of its own request"
    checks: [models]
  - id: "AC-6"
    text: "Everything ported before still passes, and the Blood code passes the type check and lint with no finding"
    checks: [all, blood]
  - id: "AC-7"
    text: "argus/AGENTS.md describes how requests are made and why, and argus/docs/changes-from-ts.md lists every deliberate difference with its reason"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  models:
    run: "sh argus/scripts/test.sh -k models:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in model-endpoints model-payloads model-answers model-schedules model-retries; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  guides:
    run: "grep -q '## Model calls' argus/AGENTS.md && grep -q '## Model calls' argus/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Argus sends sources and questions to a decision model and gets answers with probabilities. This task ports that path up to one checked answer: the endpoint and the credentials of a model, the request body, the shared schedule, retries, the reading of an answer, and the transport. Batching, receipts, the runner and the release of the lock on a signal follow in a task of their own.

## Concurrency

Up to 32 requests run at a time. Each is one `curl` child process, and one loop in the main thread starts them, looks at all of them in turn and handles what has arrived. There are no threads.

- Handling an answer writes a receipt, a journal, evaluations and the receipt again. In one loop no other request can come between those steps, as in the TypeScript event loop, so the order of files and of progress is the order in which answers are seen.
- The schedule, the pause after a rate limit and "stop after the first failure" are shared state. With one thread they need no lock and have no interleaving to get wrong.
- The loop asks for the time and for answers through services, so a test plays any interleaving with a scripted transport and a virtual clock, without a sleep.
- A child process that is still running can be ended from a signal handler with one system call. A thread inside a TLS library cannot.

The price is that `std.sys.IoChild` gives no descriptor to wait on, so the loop looks every few milliseconds while requests run. A request takes seconds.

## The key

The key goes to curl on its standard input. curl reads its settings from a file or from standard input, and the body, which can take 13 MiB, is longer than a line of settings may be in most versions of curl. So a two-line `/bin/sh` script reads the settings from its standard input into a variable that it does not export, hands them to curl through a pipe and leaves the rest of its input, the body, to curl as a descriptor. Neither the key nor the source is an argument, an environment variable or a file, also when argus is killed.

Children get a short list of variables instead of the environment of argus, so a key that is set for argus does not reach curl or git.

Verify with `sh argus/scripts/test.sh -k models:`; `sh argus/scripts/record.sh <checkout> -k models:` compares with TypeScript again. No test reaches a provider.
