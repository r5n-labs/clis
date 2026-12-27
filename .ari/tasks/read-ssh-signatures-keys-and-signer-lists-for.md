---
title: "Read SSH signatures, keys and signer lists for ari in Blood"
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
criteria:
  - id: "AC-1"
    text: "An SSH signature gives the same key type, namespace, hash algorithm and touch of a security key as in TypeScript, or is refused with the same words: signatures that ssh-keygen makes with a throwaway key, signatures of security keys, and both of them cut at every byte, with changed bytes, with lengths that are zero, too large or overlapping, and with data at the end"
    checks: [signers, recordings]
  - id: "AC-2"
    text: "A public key, its fingerprint and the lines, options, times and patterns of an allowed signers file are read as in TypeScript, and what changed between two such files is said in the same words"
    checks: [signers, recordings]
  - id: "AC-3"
    text: "No input stops the program or makes it read past the end; the one input that TypeScript answers with an internal error is refused, and docs/changes-from-ts.md says so"
    checks: [signers, changes]
  - id: "AC-4"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md names the functions for the parts that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  signers:
    run: "sh ariadne/scripts/test.sh -k signer:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/signature-texts.txt && test -s ariadne/fixtures/typescript/signer-lists.txt"
    expect: pass
    timeout: 30
  changes:
    run: "grep -q '## Signatures' ariadne/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '## Signatures' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
A decision that a person signs is kept with an SSH signature, and the keys that count stand in `.ari/allowed_signers`. ari never checks the cryptography itself, since `ssh-keygen` does, but it reads the signature to learn whether a security key was touched, and it reads the list of signers to say which key counts and what changed.

This task adds `ariadne/src/domain/decisions/` with the counterparts of `sshsig.ts`, `public-key.ts` and `allowed-signers.ts`, without the two functions that read the list from the disk or from git: those need the state of a later slice. A signature or a list may be written by an attacker, so every length, count and text of base64 is checked before it is used.

Verify with `sh ariadne/scripts/test.sh -k signer:` and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k signer:`.
