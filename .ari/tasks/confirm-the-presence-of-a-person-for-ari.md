---
title: "Confirm the presence of a person for ari in Blood"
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
depends: ["sign-and-check-the-decisions-of-a-person"]
criteria:
  - id: "AC-1"
    text: "The same settings, keys, files and terminals choose the same way to confirm as in TypeScript or are refused with the same words, and no way ever stands in for the one that was set up"
    checks: [presence, recordings]
  - id: "AC-2"
    text: "A security key confirms only with a fresh challenge that it signed after a touch, with the PIN where that is asked for, and a decision that another key signed is refused"
    checks: [presence, recordings]
  - id: "AC-3"
    text: "Touch ID is asked with the program, the script, the arguments and the environment of TypeScript, and each of its answers means the same"
    checks: [presence, recordings]
  - id: "AC-4"
    text: "At a terminal one y confirms and every other key, a paste, an end and a signal do not, and the terminal has its old mode again"
    checks: [presence]
  - id: "AC-5"
    text: "Both versions read the permission for agents and the setting of the user alike, a damaged file permits nothing, and only one request for a touch is open at a time across both versions"
    checks: [presence, recordings]
  - id: "AC-6"
    text: "No test can open a dialog: a stand-in that is missing or unknown is refused, the test program does not hold the script of the dialog, no test starts the released program for a form that asks, and the released program does not know the stand-in"
    checks: [presence]
  - id: "AC-7"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md names the functions for the parts that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  presence:
    run: "sh ariadne/scripts/test.sh -k presence:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/presence-story.txt && test -s ariadne/fixtures/typescript/touch-id.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '## Presence' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Before ari records what a person decides, it wants a sign that a person is there: a touch of a security key, Touch ID, or a key press at a terminal that no agent holds. This code chooses the way and asks. A difference is a way for an agent to approve its own work, so the choice never falls back to an easier way, and whatever cannot be read permits nothing.

This task adds `ariadne/src/services/presence/` with the counterparts of the files in `packages/ariadne/src/services/presence/`. The home of the account and the dialog of Touch ID stand behind the service `Presence`, which has no default: only the entry of the released program provides the real one. The tests and their program provide a stand-in.

No test opens a dialog, asks for a finger or a key, or uses a key of the user. Security keys are signatures that a throwaway key made in the form of one. The try with a real finger and a real key is for a person.

Verify with `sh ariadne/scripts/test.sh -k presence:` and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k presence:`.
