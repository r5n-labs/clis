---
title: "Port sisyphus to Blood: the durable release ledger"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-the-durable-release-ledger.md
lock:
  - packages/sisyphus/**
  - packages/core/**
depends: [port-sisyphus-to-blood-carry-an-unpublishable-release]
criteria:
  - id: "AC-1"
    text: "The ledger document is read and validated as `parseLedgerData` in `packages/sisyphus/src/services/release-ledger/validate.ts` does it: every key, type, pattern, cross-field rule and operation window, failing with tag `ReleaseLedgerError` and the TypeScript message `Invalid release ledger at <path>: <detail>`, and written with the TypeScript key order, two-space indentation and a final newline"
    checks: [ledger]
  - id: "AC-2"
    text: "A release ledger is created, loaded, changed, claimed, completed and removed as `ReleaseLedger` in `packages/sisyphus/src/services/release-ledger/ledger.ts` with `storage.ts` does it: under `git rev-parse --git-path sisyphus/release`, every write under the `.write.lock` file lock and checked against the `updatedAt` read before it, monotonic timestamps, operation transitions, the expected release tree and release commit set once, durable artifacts copied with their sha512 SRI and hashed once when recorded, symlinks and paths outside the release directory refused, history moved under the lock, and removal refused after external progress; each failure has the TypeScript message"
    checks: [ledger]
  - id: "AC-3"
    text: "A ledger written by the Blood code is loaded by the TypeScript `ReleaseLedger.loadActive`, and one written by the TypeScript code is loaded and changed by the Blood code, checked with `bun`"
    checks: [ledger]
  - id: "AC-4"
    text: "`sisyphus/docs/changes-from-ts.md` lists every deliberate difference this slice makes, `sisyphus/AGENTS.md` lists the new files and the `ledger:` test area, every file stays under 1000 lines, and `blood check` and `blood lint` report nothing in Sisyphus's own files"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint *.blood 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  ledger:
    run: "sh sisyphus/scripts/test.sh -k ledger:"
    expect: pass
    timeout: 3000
  all:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 3600
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 5
---
The sixth slice of the Blood rewrite of sisyphus, first part: the durable release ledger that makes a release resumable and keeps every external operation (npm publish, push, provider release) at most once. It lives outside the worktree, in the git directory, and every change is a locked compare-and-swap write. Publishing, resuming and the roll command flows that use it come in later tasks. `packages/sisyphus` is not touched.

Constraints. Git runs as the real binary in temporary repositories; nothing reaches the network or npm. The ledger format stays the TypeScript one so either implementation can resume a release the other started.

A reviewer verifies it by running the checks.
