---
title: "Port sisyphus to Blood: release source, prepared release and release summary"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-release-source-prepared-release.md
lock:
  - packages/sisyphus/**
  - packages/core/**
depends: [port-sisyphus-to-blood-git-state-and-the]
criteria:
  - id: "AC-1"
    text: "The release source hash and checkout validation behave as `hashReleaseSource`, `validateReleaseCheckout` and `getReleaseMetadataPaths` in `packages/sisyphus/src/services/ReleaseSource.ts` do, against real repositories: the Sisyphus directory, stones directory and config excluded, tracked and untracked entries sorted by path, regular files hashed with their executable bit, symbolic link targets hashed without following them, clean gitlinks hashed and dirty, moved or uninitialised ones refused, metadata outside the repository refused, and each refusal with the TypeScript message; for the same repository the Blood hash equals the one the TypeScript module computes, checked by running it with `bun`"
    checks: [source]
  - id: "AC-2"
    text: "The release plan hash is `hashReleasePlan`'s: SHA-256 over `JSON.stringify` of the plan and its stones with object keys sorted and stones ordered by id, pinned by the TypeScript test's frozen value `ff1c2169…` and equal to the TypeScript result for plans whose stones carry commits, descriptions, tags and non-ASCII text, checked with `bun`"
    checks: [source]
  - id: "AC-3"
    text: "Loading a prepared release behaves as `loadPreparedRelease` in `services/prepared-release.ts` does: `ReleaseNotPrepared`, `ReleaseSourceChanged`, `ReleasePlanChanged` and `ReleaseVersionMismatch` refusals with the TypeScript messages and hints, the archived stones read exactly, the plan hash and the archived package plan checked (snapshot date suffixes ignored), and the packages returned at their prepared versions; a stale refusal is told apart from the others as `isStaleReleaseError` does"
    checks: [prepared]
  - id: "AC-4"
    text: "The release summary and the release PR text are byte for byte those of `services/release-summary.ts` and `commands/roll-pr-body.ts`: the version list (private packages last, then by bump, at most three and `+N more`), the subject template, the release digest (commits grouped and ordered by type with breaking first, manual stones under the other heading, the reasons of each package), change lines, the release commit message and the PR title and body (plan table, carried release, change sections, the outcome section and the stones list)"
    checks: [summary]
  - id: "AC-5"
    text: "The plan of a new release behaves as `executeNewRelease` in `commands/roll.ts` up to the confirmation: options resolved from flags over config, a provider release without tags and push refused as a usage error only when every flag that disabled them was given, `No pending stones found`, ignored packages excluded with the `Excluded by config.ignore` warning, unknown packages refused, the dependency-cycle warning, the release order, the `Pending stones reference only ignored packages` case, and the preview lines"
    checks: [rollplan]
  - id: "AC-6"
    text: "`sisyphus/docs/changes-from-ts.md` lists every deliberate difference this slice makes, `sisyphus/AGENTS.md` lists the new files and test areas (`source:`, `prepared:`, `summary:`, `rollplan:`), every file stays under 1000 lines, and `blood check` and `blood lint` report nothing in Sisyphus's own files"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint *.blood 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  source:
    run: "sh sisyphus/scripts/test.sh -k source:"
    expect: pass
    timeout: 1800
  prepared:
    run: "sh sisyphus/scripts/test.sh -k prepared:"
    expect: pass
    timeout: 1800
  summary:
    run: "sh sisyphus/scripts/test.sh -k summary:"
    expect: pass
    timeout: 1800
  rollplan:
    run: "sh sisyphus/scripts/test.sh -k rollplan:"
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
The fifth slice of the Blood rewrite of sisyphus, first part: what a release is checked against and how it is described. The release source and plan hashes that bind a prepared release to its tree, loading a prepared release with its stale-release refusals, the release digest with the release commit message and the release PR text, and the plan of a new release up to the confirmation. The `roll --pr` flow itself (provider calls, the release branch, carrying an unpublishable release) is the second part, in its own task. `packages/sisyphus` is not touched.

Constraints. A release PR prepared by the TypeScript version may be published by the Blood version and the other way round during the transition, so both hashes must match byte for byte; interoperability tests compute them with the TypeScript module through `bun`. Git runs as the real binary in temporary repositories; nothing touches the network.

A reviewer verifies it by running the checks.
