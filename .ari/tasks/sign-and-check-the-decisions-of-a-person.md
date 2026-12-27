---
title: "Sign and check the decisions of a person for ari in Blood"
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
depends: ["trust-the-commands-of-a-repository-for-ari"]
criteria:
  - id: "AC-1"
    text: "The payload of a decision is the same as in TypeScript byte for byte, and a signature whose payload differs from the record, the event or the approval backs nothing and names the same members"
    checks: [decisions, recordings]
  - id: "AC-2"
    text: "Approvals, answers and accepted contracts without a valid signature do not count where the base commit or the working tree requires signatures, with the words of TypeScript"
    checks: [decisions, recordings]
  - id: "AC-3"
    text: "Each version accepts what the other one signed, with the same calls of ssh-keygen, and refuses a changed payload, another signer and a key that is not listed"
    checks: [decisions]
  - id: "AC-4"
    text: "The settings of git give the same setup or the same reason why git cannot sign, and a signing program that the repository names never runs"
    checks: [decisions, recordings]
  - id: "AC-5"
    text: "The person hears the signing program while it runs and can answer it, and nothing stays behind after a signature, a failure or a signal"
    checks: [decisions]
  - id: "AC-6"
    text: "The records and contracts of a task in earlier commits are read as in TypeScript"
    checks: [decisions, recordings]
  - id: "AC-7"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md names the functions for the parts that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  decisions:
    run: "sh ariadne/scripts/test.sh -k decision:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/decision-records.txt && test -s ariadne/fixtures/typescript/decision-story.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '## Decisions' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
A repository can require that a person signs what they decide about a task: the approval of a stage, an answer, an accepted contract. The signature is one of SSH under a text that ties the decision to its task, its place in the history and the hashes in force. This is the code that makes and checks it, so a difference is a way for an agent to decide in the place of a person, or makes the signatures of one version worthless for the other.

This task adds `ariadne/src/services/decisions/` with the counterparts of `payload.ts`, `backing.ts`, `policy.ts`, `git-signing.ts`, `sign.ts`, `verify-signature.ts`, `recording.ts` and `local-check.ts` and the parts of `allowed-signers.ts` that read files, and `ariadne/src/services/verify/record_history.blood`.

A recording holds nothing that `ssh-keygen` says, because its words differ between versions: a stand-in on the search path answers there. The tests with the real program use keys that they make themselves.

Verify with `sh ariadne/scripts/test.sh -k decision:` and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k decision:`.
