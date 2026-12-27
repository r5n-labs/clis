---
title: "Agent processes and the ledger of ari run in Blood"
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
depends: []
criteria:
  - id: "AC-1"
    text: "Which agent is chosen, the command it gets and the refusals are those of TypeScript, and the environment that reaches it holds the same variables, compared name by name for made-up environments"
    checks: [agents]
  - id: "AC-2"
    text: "An agent process is started, held back, limited, stopped, read and cut as in TypeScript, nothing of its group runs on afterwards, and a signal to ari ends it"
    checks: [agents]
  - id: "AC-3"
    text: "The turns files and logs of a run hold the same lines, names and permissions as those of TypeScript, both versions read each other's files, and a line that ari cannot read is passed over alike"
    checks: [ledger]
  - id: "AC-4"
    text: "What an agent says about its usage is read as in TypeScript for each of the five forms, also when the output is cut into pieces, broken or too long"
    checks: [usage]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md lists the functions for the slices that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  agents:
    run: "sh ariadne/scripts/test.sh -k agent:"
    expect: pass
    timeout: 900
  ledger:
    run: "sh ariadne/scripts/test.sh -k ledger:"
    expect: pass
    timeout: 900
  usage:
    run: "sh ariadne/scripts/test.sh -k usage:"
    expect: pass
    timeout: 900
  guides:
    run: "grep -q '## Agent processes and the ledger' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
`ari run`, the review and argus start other programs with what the repository says, and record each start and end in the ledger of the run. This task adds `agent-process` and `run-ledger/` of `packages/ariadne/src/services`, with the paths of a run that they need.

The check that a person trusts the commands of the repository belongs to another task. Until it is there no agent process starts: `run_agent_process` refuses, and the tests reach the code behind it with stand-in programs only.

Verify with `sh ariadne/scripts/test.sh -k agent:`, `-k ledger:` and `-k usage:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout>`.
