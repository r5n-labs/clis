---
title: "Port sisyphus to Blood: carry an unpublishable release into roll --pr"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-carry-an-unpublishable-release.md
lock:
  - packages/sisyphus/**
  - packages/core/**
depends: [port-sisyphus-to-blood-roll-pr-release-branch]
criteria:
  - id: "AC-1"
    text: "`roll --pr` finds a release recorded in the base's `currentRelease` that can never be published as `findUnpublishableRelease` in `packages/sisyphus/src/commands/roll-pr-carry.ts` does: skipped when its tags are all on origin (with `release.tags` on), the first-parent commit that added its archive judged in a temporary detached worktree with its submodules initialised and removed afterwards, a stale refusal tag taken as the reason, a sound release never carried (also when a pull merge took it in from another line, with the TypeScript warning), `ReleaseCommitNotFound` and `UnpublishedReleaseUnreadable` with the TypeScript messages and hints, and the carry warning"
    checks: [carry]
  - id: "AC-2"
    text: "A carried release joins the new release PR as `prepareRelease` and `collectReleaseData` join it: its archived stones planned with the pending stones and the stones generated from commits (pending files kept on an id clash, with the warning), the unknown-package hint naming how to drop the release, the carried section in the PR body and commit message context, and `carried` in the result document; the user's checkout and the worktree list are as before the run"
    checks: [carry]
  - id: "AC-3"
    text: "The release PR that carries a release is accepted by the TypeScript `loadPreparedRelease` on its branch, checked with `bun`"
    checks: [carry]
  - id: "AC-4"
    text: "`sisyphus/docs/changes-from-ts.md` lists every deliberate difference this slice makes and drops the interim carry row, `sisyphus/AGENTS.md` lists the new files and the `carry:` test area, every file stays under 1000 lines, and `blood check` and `blood lint` report nothing in Sisyphus's own files"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint *.blood 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  carry:
    run: "sh sisyphus/scripts/test.sh -k carry:"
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
The fifth slice of the Blood rewrite of sisyphus, third part: a release PR merged after its base moved past the cut can never be published, because its source hash no longer matches. The next `roll --pr` finds such a release, judges it at the commit that merged it in a temporary worktree, and carries its stones into the new release PR. `packages/sisyphus` is not touched.

Constraints. The user's checkout is never moved to an older commit to judge it; a temporary detached worktree is used and removed. Git runs as the real binary in temporary repositories with a local bare origin; nothing reaches the network, GitHub or GitLab.

A reviewer verifies it by running the checks.
