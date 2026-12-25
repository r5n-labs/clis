---
title: "Port hydra to Blood: App mode without gh"
pack: "basic"
priority: "high"
labels: ["blood-port", "hydra"]
scope: ["hydra/**"]
lock:
  - packages/hydra/**
  - packages/core/**
  - workspace.blood
  - hydra/src/services/lock_file.blood
depends: ["port-hydra-to-blood-the-github-api"]
criteria:
  - id: "AC-1"
    text: "With a GitHub App configured, every request to GitHub goes through curl and none through gh: on a PATH without gh, a listing with its next page and an entity tag answered with 304, a registration token and the installation token itself succeed"
    checks: [github]
  - id: "AC-2"
    text: "GitHub receives from curl what it receives from the TypeScript client: method, path, `Accept`, `X-GitHub-Api-Version`, `User-Agent: r5n-hydra`, `Authorization: Bearer`, `If-None-Match`, and no body. The scenarios recorded from the TypeScript client give the same results, requests and waits through curl as through gh"
    checks: [github]
  - id: "AC-3"
    text: "A redirect is not followed in App mode: it fails with its status, as in TypeScript, and curl gets no `--location`"
    checks: [github]
  - id: "AC-4"
    text: "The token, the JWT and every header reach curl through its standard input: none is among its arguments, in a failure or in a recording, and no `.curlrc` is read"
    checks: [github]
  - id: "AC-5"
    text: "With the gh login every request stays one `gh api` process, unchanged"
    checks: [github, all]
  - id: "AC-6"
    text: "hydra/docs/changes-from-ts.md no longer says that a GitHub App needs gh, and says which programs each mode needs; hydra/AGENTS.md describes the two transports"
    checks: [guides]
  - id: "AC-7"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  github:
    run: "sh hydra/scripts/test.sh -k github:"
    expect: pass
    timeout: 900
  all:
    run: sh hydra/scripts/test.sh
    expect: pass
    timeout: 1800
  guides:
    run: "! grep -q 'also when a GitHub App is configured' hydra/docs/changes-from-ts.md && grep -q 'curl' hydra/docs/changes-from-ts.md && grep -q 'ask_with_curl' hydra/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The README of Hydra asks for "an authenticated `gh`, or a GitHub App". The Blood port sent every request through `gh api`, so a host with only an App could no longer run Hydra. This task gives App mode the transport that already fetches the installation token: curl, with the headers on its standard input.

`gh` mode stays on `gh api`. The App still needs `openssl` for its JWT, which TypeScript did not need; the coordinator has that question, and this task does not change it.

Verify with `sh hydra/scripts/test.sh -k github:`. To compare with TypeScript again, run `sh hydra/scripts/record.sh <checkout> -k github:`, which talks only to a server on the loopback interface.
