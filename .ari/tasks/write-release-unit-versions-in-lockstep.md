---
title: "Write release unit versions in lockstep"
pack: "autonomous"
scope:
  - packages/sisyphus/src/**
  - packages/sisyphus/tests/services/release-unit-version.test.ts
  - packages/sisyphus/tests/commands/roll-release-unit-lockstep.test.ts
  - .ari/designs/write-release-unit-versions-in-lockstep.md
lock:
  - packages/sisyphus/tests/services/PackageUpdater.test.ts
  - packages/sisyphus/tests/commands/roll-preflight.test.ts
  - packages/sisyphus/tests/commands/roll-publish-refusal.test.ts
  - packages/sisyphus/tests/commands/roll-pr.test.ts
  - packages/sisyphus/tests/services/release-unit-discovery.test.ts
depends: [discover-release-units-from-the-sisyphus-config]
criteria:
  - id: "AC-1"
    text: "`PackageUpdater.updateAll` on a release unit package moves the unit from its version to its new version in every place that holds it: the `version` of every member manifest; every entry of `dependencies`, `devDependencies`, `optionalDependencies` and `peerDependencies` in a member manifest that names another member of the unit, set to the exact new version; and the single capture group of each `versionFiles` pattern (compiled with the `m` flag), with every other byte of that file left as it was. Entries that name packages outside the unit and the manifests' JSON layout stay as they were, and `rollback` restores every file it wrote byte for byte"
    checks: [unit-version]
  - id: "AC-2"
    text: "Before it writes anything, the writer checks that the unit is in lockstep at its current version: each member's `version`, each pin between members and each version file capture equals it, and each version file pattern matches its file exactly once. Otherwise it throws `Exit` with `_tag` `ReleaseUnitVersionMismatch`, the message `Release unit <id> is not in lockstep at <version>: ` followed by every disagreeing location (`<file> version is <found>`, `<file> <kind>.<member> is <found>`, `<file> matches its version pattern <n> times`, with `missing` for an absent value) joined by `; `, and the hint `Set every member, pin between members and version file of <id> to <version>, then release again`, and writes no file. `sis roll` refuses the same way in its preflight, before it changes any file, and `sis roll --dry-run --json` reports that refusal as a blocker with status `blocked` and exit code 1"
    checks: [unit-version, unit-roll]
  - id: "AC-3"
    text: "Every member manifest and version file is a file the release owns: `sis roll` commits all of them, with the new version, in the release commit beside `<root>/CHANGELOG.md`, and an uncommitted change to a version file blocks the roll with `Release files have uncommitted changes`; `sis roll --pr` writes, stages and commits the same files on the release branch and records the unit under its launcher name in `currentRelease`"
    checks: [unit-roll]
  - id: "AC-4"
    text: "Publish-only refuses disagreeing versions: `sis roll --publish-only`, its dry run included, fails with `_tag` `ReleaseVersionMismatch` (exit 1, nothing tagged or published) when a unit in `currentRelease` has a member, a pin between members or a version file that is not at the unit's new version, with the message `Release unit <id> is not at <version>: ` followed by the disagreeing locations as in AC-2 and the hint `Check out the exact release commit before publishing`; when every location agrees the dry run reports status `planned`"
    checks: [unit-roll]
  - id: "AC-5"
    text: "Everything else behaves as before: the locked suites pass unchanged, and the release, preflight, publish-only and release-PR suites that cover the changed modules pass"
    checks: [unchanged]
checks:
  unit-version:
    run: bun test packages/sisyphus/tests/services/release-unit-version.test.ts --timeout 60000
    expect: pass
    timeout: 300
  unit-roll:
    run: bun test packages/sisyphus/tests/commands/roll-release-unit-lockstep.test.ts --timeout 60000
    expect: pass
    timeout: 900
  unchanged:
    run: bun test packages/sisyphus/tests/services/PackageUpdater.test.ts packages/sisyphus/tests/commands/roll-preflight.test.ts packages/sisyphus/tests/commands/roll-publish-refusal.test.ts packages/sisyphus/tests/commands/roll-pr.test.ts packages/sisyphus/tests/services/release-unit-discovery.test.ts packages/sisyphus/tests/services/release-orchestrator-flow.test.ts --timeout 60000
    expect: pass
    timeout: 1500
invariants:
  - bun check
  - bun biome check packages/sisyphus
  - bun run lint:size
budget:
  attempts: 4
---
A release unit (task `discover-release-units-from-the-sisyphus-config`) is one package in the release plan, but its version lives in several files: the `version` of every member manifest, the exact pins with which the launcher's `optionalDependencies` name the platform packages, and files such as `atlas/package.blood`. Today `PackageUpdater` writes only `pkg.file`, so a unit would release with only its launcher bumped, pinning platform versions that are never published.

This task makes the version writer lockstep: one call moves every member manifest, every pin between members and every configured version file from the unit's version to its new one, after checking that all of them agreed on the old version, and records every original for rollback. The member manifests and version files become files the release owns (`Package.releaseFiles`), so the release commit, `roll --pr` and the dirt checks cover them. Publish-only, which trusts the versions in the checkout, refuses a unit whose files disagree with `currentRelease`, through the existing `ReleaseVersionMismatch` refusal so that `roll --pr`'s carry treats such a release as unpublishable. Tags, the ledger, publish order and the prebuilt intake follow in later tasks.

A reviewer verifies it with `tests/services/release-unit-version.test.ts` (the writer, its rollback and every refusal, with exact messages) and `tests/commands/roll-release-unit-lockstep.test.ts` (real git: the release commit's files, the dirt check, the dry-run blocker, `roll --pr` and the publish-only refusal), and with the locked suites, which pass unchanged.
