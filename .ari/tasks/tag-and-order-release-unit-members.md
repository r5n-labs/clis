---
title: "Tag and order release unit members"
pack: "autonomous"
scope:
  - packages/sisyphus/src/**
  - packages/sisyphus/tests/services/release-ledger-unit.test.ts
  - packages/sisyphus/tests/commands/roll-release-unit-tags.test.ts
  - .ari/designs/tag-and-order-release-unit-members.md
lock:
  - packages/sisyphus/tests/services/ReleaseLedger.test.ts
  - packages/sisyphus/tests/services/release-ledger-integrity.test.ts
  - packages/sisyphus/tests/services/release-report.test.ts
  - packages/sisyphus/tests/services/release-orchestrator-flow.test.ts
  - packages/sisyphus/tests/services/release-orchestrator-resume.test.ts
  - packages/sisyphus/tests/services/release-orchestrator-resume-provider.test.ts
  - packages/sisyphus/tests/commands/roll-preflight.test.ts
  - packages/sisyphus/tests/commands/roll-push-rejected.test.ts
  - packages/sisyphus/tests/services/release-unit-version.test.ts
  - packages/sisyphus/tests/commands/roll-release-unit-lockstep.test.ts
depends: [write-release-unit-versions-in-lockstep]
criteria:
  - id: "AC-1"
    text: "A release ledger records a release unit as its members: `packages` lists every member in its configured order with the launcher last, at the position the unit holds in the release order, each with its own `name`, `file` and `isPrivate` and the unit's `oldVersion` and `newVersion`; every member except the launcher carries `releasedBy` with the launcher's name. With tags enabled `releaseTags` holds `<member>@<newVersion>` for every member, and with npm enabled every public member has its own npm operation. The schema version stays 1 and a ledger without `releasedBy` parses as before"
    checks: [ledger-unit, unit-tags, unchanged]
  - id: "AC-2"
    text: "Ledger validation refuses, with `Invalid release ledger at packages[<n>].releasedBy: <reason>`, a `releasedBy` that names the package itself (`must name another package`), names no package of the ledger (`names unknown package <name>`), names a package that has `releasedBy` itself (`names <name>, which is released by <other>`) or names a package at other versions (`names <name>, which is at other versions`); it refuses a provider release configured for a package with `releasedBy` (`Invalid release ledger at operations.providerReleases.<name>: <name> is released by <launcher>`, and `configureProviderRelease` refuses the same); and completion requires a completed provider release only for packages without `releasedBy`"
    checks: [ledger-unit]
  - id: "AC-3"
    text: "`sis roll --tags --push` creates and pushes one tag per member, every one at the release commit; the tag preflight refuses a member tag that already exists with `_tag` `ReleaseTagExists` naming it before any file changes; `sis roll --dry-run --json` lists every member in `packages` (old and new version, `private`) and every member tag in `tags`; and `sis roll --create-release` creates exactly one provider release, for the launcher tag, and completes the release"
    checks: [unit-tags]
  - id: "AC-4"
    text: "`sis roll --resume` rebuilds a unit from the ledger's members and the workspace at the release commit: after a rejected push it pushes every member tag and completes. When the workspace no longer declares a release unit whose launcher and members match the ledger (same names and files in the same order), resume refuses with `Release <id> records release unit <launcher>, which .sisyphus/config.json at the release commit no longer declares with the same members` and the hint `Restore units in .sisyphus/config.json, or run sis roll --abort if nothing external has started`, before any external operation"
    checks: [unit-tags]
  - id: "AC-5"
    text: "Releases without units behave as before: the locked suites pass unchanged"
    checks: [unchanged]
checks:
  ledger-unit:
    run: bun test packages/sisyphus/tests/services/release-ledger-unit.test.ts --timeout 60000
    expect: pass
    timeout: 300
  unit-tags:
    run: bun test packages/sisyphus/tests/commands/roll-release-unit-tags.test.ts --timeout 60000
    expect: pass
    timeout: 900
  unchanged:
    run: bun test packages/sisyphus/tests/services/release-ledger-integrity.test.ts packages/sisyphus/tests/services/release-report.test.ts packages/sisyphus/tests/services/release-orchestrator-flow.test.ts packages/sisyphus/tests/services/release-orchestrator-resume.test.ts packages/sisyphus/tests/services/release-orchestrator-resume-provider.test.ts packages/sisyphus/tests/commands/roll-preflight.test.ts packages/sisyphus/tests/commands/roll-push-rejected.test.ts packages/sisyphus/tests/services/release-unit-version.test.ts packages/sisyphus/tests/commands/roll-release-unit-lockstep.test.ts --timeout 60000
    expect: pass
    timeout: 1800
invariants:
  - bun check
  - bun biome check packages/sisyphus
  - bun run lint:size
budget:
  attempts: 4
---
After the first two tasks a release unit is one package in the plan with one version written in lockstep, but the release still treats it as that one package: it tags only the launcher, records only the launcher in the ledger and would publish only the launcher. A unit ships every member to npm, so each member needs its own npm operation, its own tag (`@r5n/atlas-linux-x64@0.10.0` beside `@r5n/atlas@0.10.0`) and a place in the publish order, while the provider release, which describes the product, stays one release for the launcher.

This task expands a unit into its members at the release boundary: the ledger, tags, pushes, npm operations and the reports see members; changelogs, the commit message, stones and the provider release keep seeing the unit. The ledger marks the members that the launcher's provider release covers with an optional `releasedBy`, so completion can still demand a provider release for everything else. `sis roll --resume`, which rebuilds packages from the ledger, regroups members into their unit from the workspace at the release commit, refusing when the configured unit no longer matches what was recorded. Artifact preparation for units (the prebuilt intake) and the publish order tests follow in the next task.

`ReleaseLedger.test.ts` is not a check here: two of its live-lock tests fail on this machine before any change of this branch (baseline run), so it is left untouched rather than locked as passing.

A reviewer verifies it with `tests/services/release-ledger-unit.test.ts` (ledger records, every validation refusal, completion) and `tests/commands/roll-release-unit-tags.test.ts` (real git with a local remote and a stubbed `gh`: member tags pushed, an existing member tag refused, the dry-run report, one provider release, resume after a rejected push, and the resume refusal), and with the locked suites.
