---
title: "The commands that record a decision in Blood"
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
depends: ["what-waits-for-a-person-in-blood"]
criteria:
  - id: "AC-1"
    text: "Every mode of the two commands gives the exit code, the document, the text and the failure of TypeScript, and every combination of options is refused or accepted as there"
    checks: [decide, propose, recordings]
  - id: "AC-2"
    text: "What a person reads before they confirm, and the reason in the dialog of Touch ID, are those of TypeScript for made decisions of every kind, at every width"
    checks: [decide, recordings]
  - id: "AC-3"
    text: "Nothing is recorded unless the person confirmed exactly what was shown: a cancelled, interrupted or failed confirmation and a changed task leave every file as it was"
    checks: [decide, recordings]
  - id: "AC-4"
    text: "Several decisions are recorded in the order of TypeScript after one confirmation, and when one fails the later ones are reported as not reached"
    checks: [decide, recordings]
  - id: "AC-5"
    text: "The form lists what can be recorded as it is before what needs a typed text, and an unattended run or an agent only gets the list"
    checks: [decide, recordings]
  - id: "AC-6"
    text: "A proposal is filed, refused and withdrawn as in TypeScript, and names the command with which a person accepts it"
    checks: [propose, recordings]
  - id: "AC-7"
    text: "The Blood code passes the type check and lint with no finding, and the guides name the functions for the callers and every wanted difference"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  decide:
    run: "sh ariadne/scripts/test.sh -k decide:"
    expect: pass
    timeout: 1200
  propose:
    run: "sh ariadne/scripts/test.sh -k propose:"
    expect: pass
    timeout: 1200
  recordings:
    run: "test -s ariadne/fixtures/typescript/decide-screens.txt && test -s ariadne/fixtures/typescript/decide-commands.txt && test -s ariadne/fixtures/typescript/decide-form.txt && test -s ariadne/fixtures/typescript/propose.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q 'decide_together' ariadne/AGENTS.md && grep -q 'run_propose' ariadne/AGENTS.md && grep -q 'nothing ticked' ariadne/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---

The commands with which a person decides and an agent proposes: `commands/approve*.ts` and `commands/propose.ts` of `packages/ariadne`, on top of `services/approvals`.

A person confirms every decision through `confirm_presence`; the tests replace the dialog and the security key by stand-ins and never open a real one. The TypeScript form of #263 is the one that this ports.

Verify with `sh ariadne/scripts/test.sh -k decide:` and `-k propose:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k decide:`.
