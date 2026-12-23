---
title: "Give the stale-release follow-up clone a git identity"
pack: "autonomous"
scope:
  - packages/sisyphus/tests/commands/roll-pr-stale.test.ts
  - .ari/designs/give-the-stale-release-follow-up-clone-a.md
lock:
  - packages/sisyphus/src/**
  - packages/sisyphus/tests/helpers/**
depends: []
criteria:
  - id: "AC-1"
    text: "In packages/sisyphus/tests/commands/roll-pr-stale.test.ts, `landFixFromAnotherClone` configures `user.email`, `user.name` and `commit.gpgsign false` in its fresh clone before `landCommit` commits there, through one local helper that `addLocalSubmodule` uses as well, so the four guard cases ('never carries a sound release at the base tip because of local files that only the current branch ignores' and 'neither fails nor carries a sound release at the base tip because of the current branch's submodule commit', dry run false and true) no longer fail with 'Author identity unknown' on a Linux host whose user has no name; on ubuntu-latest (the required Ariadne Verify job re-runs the `stale` check of this task and of carry-an-unpublishable-release-into-the-next-release) and in an `oven/bun:1.4.5` container on a copy of the tracked files, the whole file passes, where before this task those four cases fail there"
    checks: [stale]
  - id: "AC-2"
    text: "Nothing else changes: no file under packages/sisyphus/src or packages/sisyphus/tests/helpers changes, no test case of roll-pr-stale.test.ts is added, removed, renamed or loses an assertion, and the done contract of carry-an-unpublishable-release-into-the-next-release stays byte for byte, all against e1535de6, the commit that finished that task; `bun check`, `bun biome check packages/sisyphus` and `bun run lint:size` pass"
    checks: [stale, contract]
checks:
  stale:
    run: bun test packages/sisyphus/tests/commands/roll-pr-stale.test.ts --timeout 30000
    expect: pass
    timeout: 600
  contract:
    run: git diff --quiet e1535de6 -- packages/sisyphus/src packages/sisyphus/tests/helpers .ari/tasks/carry-an-unpublishable-release-into-the-next-release.md
    expect: pass
    timeout: 60
invariants:
  - bun check
  - bun biome check packages/sisyphus
  - bun run lint:size
budget:
  attempts: 3
---
CI on pull request #204 failed in Linux Tests and Ariadne Verify: four guard cases of roll-pr-stale.test.ts land a follow-up fix from a fresh clone of the fixture's bare origin, and that clone had no `user.email` or `user.name`. On macOS git derives an identity from the account's full name, so the cases pass locally; on ubuntu-latest the runner account has no name, so `git commit` exits 128 with 'Author identity unknown' and the cases fail before they assert anything. The fix gives that clone the same test identity the submodule fixture already sets, through one small helper in the test file. Production code, the shared helpers and the done task's frozen contract stay untouched; its `stale` check is the one that must pass on Linux.

A reviewer verifies it by running the `stale` check, and by running the file in `oven/bun:1.4.5` (with git installed) on a copy of the tracked files, once as it is and once with the three new `git config` calls of the follow-up clone removed: the four guard cases fail only in the second run.
