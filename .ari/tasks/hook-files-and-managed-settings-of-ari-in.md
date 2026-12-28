---
title: "Hook files and managed settings of ari in Blood"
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
depends: ["hook-adapters-active-workspace-and-scope-of-ari"]
criteria:
  - id: "AC-1"
    text: "The hooks of a project and of a user are put into the settings of each agent and taken out again as in TypeScript, on generated settings files too: comments, key order, line ends and entries of others stay, and a file that ari cannot read stays byte for byte with a refusal"
    checks: [hookfile, recordings]
  - id: "AC-2"
    text: "Receipts, recorded keys and file views are the same as in TypeScript, and what one version installs the other one removes without a trace, both ways round"
    checks: [managed, recordings]
  - id: "AC-3"
    text: "The git hooks are planned, installed and removed as in TypeScript, and never beside a hook manager or over a hook of the user"
    checks: [githooks, recordings]
  - id: "AC-4"
    text: "The ari block of AGENTS.md and the configuration are written as in TypeScript, and the text around them stays"
    checks: [agentsmd, recordings]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md lists the functions for the slices that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  hookfile:
    run: "sh ariadne/scripts/test.sh -k hookfile:"
    expect: pass
    timeout: 900
  managed:
    run: "sh ariadne/scripts/test.sh -k managed:"
    expect: pass
    timeout: 900
  githooks:
    run: "sh ariadne/scripts/test.sh -k git-hooks:"
    expect: pass
    timeout: 900
  agentsmd:
    run: "sh ariadne/scripts/test.sh -k agents-md:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/hook-files.txt && test -s ariadne/fixtures/typescript/git-hooks.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q 'install_managed_file' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
ari edits settings files that belong to other programs and to the user. An edit that loses something, or an uninstall that leaves something behind, breaks a tool that has nothing to do with ari.

This task adds `hooks/{install,install-receipt,git,user-hooks,settings-keys}`, `integrations/` and `agents-md` of `packages/ariadne/src/services`. Files of either version have to work with the other one, so receipts and settings have the same bytes.

Verify with `sh ariadne/scripts/test.sh -k hookfile:` and the other prefixes, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout>`.
