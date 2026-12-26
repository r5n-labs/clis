---
title: "Port sisyphus to Blood: git state and the run lock"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-git-state-and-the.md
lock:
  - packages/sisyphus/**
  - packages/core/**
depends: [port-sisyphus-to-blood-version-writer-and-dependency]
criteria:
  - id: "AC-1"
    text: "File locks behave as `acquireFileLock` and `releaseFileLock` in `packages/sisyphus/src/services/release-ledger/write-lock.ts` do, on the same files and format, so a lock either version takes blocks the other: a private owner sidecar `<lock>.<uuid v4>.owner` holding the six-key metadata (`acquiredAt`, `hostname`, `ownerId`, `pid`, `processStartedAt`, `schemaVersion: 2`) hard-linked to the lock path and synced, up to three attempts; a held lock refused naming its holder (live owner, unknown liveness, another host, malformed metadata, incomplete or invalid ownership, a stale claim left behind); a lock whose owner process is dead (same host, start time differs or the pid is gone) recovered through the `.claim` rename and identity checks; release refusing when ownership or the owner id changed; and process identities in the TypeScript format (`linux:<boot id>:<start time>` from `/proc`, otherwise `ps:<lstart>` from `ps -o lstart=` with `LC_ALL=C` and `TZ=UTC`), the own identity read once per run"
    checks: [lock]
  - id: "AC-2"
    text: "The release run lock behaves as `services/release/run-lock.ts` does: `release-run.lock` beside the ledger directory (`git rev-parse --git-path sisyphus/release`, resolved from the repository root), a second holder refused with `_tag` `ReleaseInProgress`, the TypeScript message `Another release is running in this repository` and its hint, the holder's own process counting as live, a failure to release it reported as a warning rather than an error, and the push record `release-run.lock.push` (`{hostname, pid, processStartedAt}`, mode 0600, written through a temporary file and a rename) refusing the run while a recorded push is alive, unknown, unreadable or on another host and removed when its process is dead"
    checks: [lock]
  - id: "AC-3"
    text: "Git state behaves as `services/release/git-state.ts` does, against real repositories: `HEAD`'s commit and symbolic reference, `rev-parse --verify` and `cat-file -e <oid>^{commit}`, literal top-level pathspecs, the owned-path fingerprint (SHA-256 over the length, a NUL and the bytes of `status --porcelain=v1 -z --untracked-files=all`, `diff --cached --binary --no-ext-diff` and `diff --binary --no-ext-diff`, as hex), owned paths normalised inside the repository and refused when they are symbolic links or escape it, unstaging owned paths, the uncommitted sources outside excluded paths with renames and copies read as one entry, and rollback refs restored in one `git update-ref --stdin` transaction; the publish-source checks that need `ReleaseSource` come with the publish slice"
    checks: [gitstate]
  - id: "AC-4"
    text: "A lock taken by the TypeScript `acquireFileLock` in a live process refuses the Blood run lock, a lock held by Blood refuses the TypeScript one, and a lock left by an exited TypeScript process is recovered by Blood, each checked by running the TypeScript module with `bun` in a temporary repository"
    checks: [lock]
  - id: "AC-5"
    text: "`sisyphus/docs/changes-from-ts.md` lists every deliberate difference this slice makes, `sisyphus/AGENTS.md` lists the new files and test areas (`lock:`, `gitstate:`), every file stays under 1000 lines, and `blood check` and `blood lint` report nothing in Sisyphus's own files"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint *.blood 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  lock:
    run: "sh sisyphus/scripts/test.sh -k lock:"
    expect: pass
    timeout: 1800
  gitstate:
    run: "sh sisyphus/scripts/test.sh -k gitstate:"
    expect: pass
    timeout: 1800
  all:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 2400
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 5
---
The fourth slice of the Blood rewrite of sisyphus: the Git queries every release step makes and the run lock that keeps two releases from running at once in one repository. File locks with stale-owner recovery, process identities, the run lock and its push record, and the Git state helpers of `services/release/git-state.ts`. The ledger itself, which uses the same file lock for its writes, comes with the publish slice. `packages/sisyphus` is not touched.

Constraints. During the transition the TypeScript and Blood versions may run against the same repository, so they must use the same lock files, sidecars and metadata and honour each other's locks. Git runs as the real binary in temporary repositories; nothing touches the network.

A reviewer verifies it by running the checks, including the interoperability tests that run the TypeScript lock with `bun`.
