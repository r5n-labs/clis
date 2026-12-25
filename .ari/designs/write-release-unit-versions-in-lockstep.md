# Write release unit versions in lockstep

## Problem

A release unit is one package in the release plan (one stone, one changelog, one node), but its version lives in many files. For Atlas: `version` in `atlas/npm/atlas/package.json` and the three platform manifests, the three exact `optionalDependencies` pins of the launcher, and `version` in `atlas/package.blood`. `PackageUpdater` writes only `pkg.file`, so rolling a unit today would bump the launcher alone, and the launcher would pin platform versions that never get published: `npm install` would succeed without a binary. The same files must also be committed by the release, staged by `roll --pr` and covered by the checks that refuse a dirty release, and a publish-only run, which trusts the versions in the checkout, must refuse a unit whose files disagree.

## Context

- `services/PackageUpdater.ts` `updateAll(packages)` reads `pkg.file`, writes `version` through `updateJson` (layout-preserving) and keeps each original in `originals` for `rollback`. The orchestrator calls it in `updatePackageVersions` (roll), `roll-pr.ts` `updatePackages` calls it and stages `packages.map((p) => p.file)`.
- `release/session.ts` `getOwnedPaths` is the list of files the release commit takes (`git commit --only`) and that `preflight.ts` `assertOwnedPathsClean` requires to be clean; it lists `pkg.file`, the changelogs, the config and the stones.
- `preflight.ts` `listChecks` runs every read-only check before the first change; `inspectPreflight` collects their failures for `roll --dry-run`, which reports them as blockers with status `blocked`.
- `prepared-release.ts` `loadPreparedRelease` is the one definition of a publishable `currentRelease`; it refuses a package whose manifest is not at `currentRelease`'s new version with `ReleaseVersionMismatch`, one of `STALE_RELEASE_TAGS` that `roll --pr`'s carry treats as "can never be published".
- After task `discover-release-units-from-the-sisyphus-config`, a unit package has `unit` (`members`, `versionFiles` with a pattern validated to have one capture group, compiled with `VERSION_FILE_PATTERN_FLAGS` `m`), its version is the launcher's and its `directory` is the root.
- Knowledge consulted:
  - a-merged-release-commit-whose-publish: a release commit that cannot be published must be reverted; refusing a mismatch through `ReleaseVersionMismatch` lets `roll --pr` carry it instead of leaving it stuck.
  - mutation-checks-of-git-or-release: release tests run inside their fixtures through `process.chdir`.

## Options

1. **A lockstep writer behind `PackageUpdater`, plus `Package.releaseFiles`.** A new `services/release-unit-version.ts` reads every location (member versions, member-to-member pins, version file captures), reports disagreements, and computes all new contents before writing any; `PackageUpdater` delegates unit packages to it and keeps the originals. `Package.releaseFiles` lists member manifests and version files, and every place that lists release files uses it. Cost: one module and a getter; the version reading is shared by the roll preflight and the publish-only refusal.
2. **Expand the unit into member packages before the writer** and let `PackageUpdater` write each manifest. It would set `version` but not the pins (which are not `workspace:` specifiers) and not `package.blood`, so both would need special cases anyway, and the expansion would leak into the changelog and commit message, which must see one package.
3. **Delegate the bump to a unit script** (for Atlas a `bump.sh`). Every unit would need its own script, sisyphus could not check the result or roll it back, and the publish-only check would still need to read the files.

## Decision

Option 1. The writer has one job: move every location from the old version to the new one, refusing when they did not agree on the old one. It works on the unit descriptor alone, so the roll, `roll --pr` and publish-only share it:

- `findUnitVersionProblems(unit, version)` returns the disagreeing locations in a fixed order (members in configured order with their version, then their pins in `DEPENDENCY_KINDS` order, then version files): `<file> version is <found>`, `<file> <kind>.<member> is <found>`, `<file> matches its version pattern <n> times`, with `missing` for an absent value. A file that cannot be read or parsed throws `Exit` naming the unit and the file.
- `assertUnitLockstep(unit, version)` throws `ReleaseUnitVersionMismatch` with those locations joined by `; `.
- `writeUnitVersion(unit, from, to, originals)` asserts lockstep at `from`, computes every new content (manifest via `updateJson` with `version` and member pins set to `to`; version file via the capture group's indices from the `d` flag), then writes them, recording each original once.
- `PackageUpdater.updatePackage` delegates unit packages to it; `Package.releaseFiles` is `[file]` for a package and members plus version files for a unit; `getOwnedPaths` and `roll-pr`'s `updatePackages` use it.
- `preflight.ts` adds a check, in the roll scope only, that each unit is in lockstep at its current version, so `roll --dry-run` reports a mismatch as a blocker and a roll refuses before any file changes.
- `loadPreparedRelease` checks each unit against its new version and refuses with `ReleaseVersionMismatch` and `Release unit <id> is not at <version>: ...`, so publish-only and its dry run refuse, and the carry treats the release as unpublishable.

## Acceptance criteria

- AC-1: the writer moves every member version, member pin and version file capture to the new version, leaves everything else byte for byte, and rollback restores every file.
- AC-2: the writer, the roll preflight and the dry run refuse a unit that is not in lockstep at its current version with `ReleaseUnitVersionMismatch`, listing every disagreeing location, before any file changes.
- AC-3: member manifests and version files are owned release files: committed by `sis roll`, checked for dirt, and written, staged and committed by `roll --pr`, which records the unit under its launcher name.
- AC-4: publish-only and its dry run refuse a unit whose files are not at the new version with `ReleaseVersionMismatch`, and plan it when they are.
- AC-5: the locked and related suites pass unchanged.

## Scope

Inside: `packages/sisyphus/src/services/release-unit-version.ts` (new), `services/PackageUpdater.ts`, `domain/Package.ts` (`releaseFiles`), `services/release/session.ts`, `services/release/preflight.ts`, `services/prepared-release.ts`, `commands/roll-pr.ts`, `services/index.ts` if an export is needed, and the two new test files.

Left alone: tags, the ledger and its schema, publish order, npm packing (later tasks), the docs (last task) and the repository's own config.

## Risks and open questions

- A unit whose launcher has no pin to a platform member passes the lockstep check; requiring the pins is the job of the unit's own pack script (`atlas/scripts/pack.sh` already checks them), and sisyphus rewrites only the pins that exist.
- A version file pattern that matches inside a longer token (for example `toolchain` beside `version`) is the config author's responsibility; the exactly-once rule catches a pattern that is too loose to be unambiguous.
- Between this task and the next one, tags and the ledger still name only the launcher; no repository config declares a unit until all five tasks have landed.
