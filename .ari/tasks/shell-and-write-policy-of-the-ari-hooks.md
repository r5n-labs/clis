---
title: "Shell and write policy of the ari hooks in Blood"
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
depends: ["hook-files-and-managed-settings-of-ari-in"]
criteria:
  - id: "AC-1"
    text: "Every command of the TypeScript tests of the shell hook gets the same decision with the same reason as in TypeScript, and so do generated command lines in repositories with an active task, without one, with a changed contract and with a broken configuration"
    checks: [policy, recordings]
  - id: "AC-2"
    text: "What a command line writes, where each of its commands runs and which names of ari it holds are read as in TypeScript, on generated command lines too"
    checks: [shell, recordings]
  - id: "AC-3"
    text: "An edit is allowed or refused as in TypeScript: the scope and the locks of the task, the files of ari in the project and in the home directory, and the files of git, also behind links"
    checks: [policy, recordings]
  - id: "AC-4"
    text: "A command line that is made to take long ends with a failure, never with an answer about a part of it"
    checks: [policy]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md lists the functions for the slices that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  shell:
    run: "sh ariadne/scripts/test.sh -k shell:"
    expect: pass
    timeout: 900
  policy:
    run: "sh ariadne/scripts/test.sh -k policy:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/policy-commands.txt && test -s ariadne/fixtures/typescript/policy-edits.txt && test -s ariadne/fixtures/typescript/shell-steps.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q 'shell_decision' ariadne/AGENTS.md && grep -q 'edit_problem' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The hooks before a command and before an edit decide what an agent may do. A command that is not stopped is worse than one that is stopped without need, so the Blood version may never be laxer than the TypeScript one.

This task adds `hooks/{shell-places,shell-writes,shell-mentions,shell-policy,home-guard,write-policy,approve-policy}` of `packages/ariadne/src/services`. The words, braces and flows of a command line are there already. The permission of a person that lets agents start the approval dialog comes with the presence slice; until then `ari approve` stays denied.

Verify with `sh ariadne/scripts/test.sh -k policy:` and `-k shell:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout>`.
