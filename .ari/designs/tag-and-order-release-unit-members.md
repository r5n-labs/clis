# Tag and order release unit members

## Problem

A release unit is one package in the release plan, but on npm it is several packages: three platform packages and the launcher for Atlas. Each of them needs an npm operation, an artifact and a registry in the ledger, a tag in git (so `roll --pr`'s carry and people can see which versions were released) and a place in the publish order that keeps the launcher last. The provider release describes the product and stays single. Today every release step iterates the logical packages, so a unit would get one tag, one npm operation and one provider release, all for the launcher.

## Context

- `release/ledger-plan.ts` `initializeExternalRelease` creates the ledger from the release's packages; `ReleaseLedger.create` derives `releaseTags` and the npm operations from `packages`, and `release-ledger/validate.ts` requires `releaseTags` to equal `packages` exactly and npm operations for every public package. `ensureLedgerPlan` resolves an npm registry per npm operation and configures one provider release per package.
- `assertCompletionReady` (run by `parseLedgerData` for a completed ledger) requires a completed provider release for every ledger package when `createRelease` is on.
- `release/local-release.ts` `createReleaseTags` tags each package when no ledger exists (tags without push, npm or provider release); `preflight.ts` `assertReleaseTagsAvailable` checks the same names.
- `release/resume.ts` rebuilds `Package` objects from `ledger.packages` and passes them to npm preparation, publication and provider releases.
- `release-report.ts` reports ledger packages and tags, or, without a ledger, the planned packages and predicted tags.
- Knowledge consulted: a release commit that cannot be published must be revertible (the abort path deletes `releaseTags`, which keeps working because member tags are ledger tags); release tests run inside their fixtures through `process.chdir`.

## Options

1. **Expand members at the release boundary, mark covered members with `releasedBy`.** `Package.releaseMembers()` returns the package itself, or for a unit one `Package` per member at the unit's versions in configured order. The ledger, tags, registries, npm preparation and reports use the expansion; provider releases, changelogs and commit messages keep the logical packages. A ledger member that the launcher's provider release covers gets an optional `releasedBy: <launcher>`, so validation can still require a provider release for every other package. Cost: one optional ledger field, validated strictly.
2. **Keep the ledger logical and add member lists beside it** (member npm operations, member tags). Every validation that ties operations and tags to `packages` would need a second source of names, and resume would need both; more schema change, not less.
3. **Create a provider release for every member.** No ledger change, but four GitHub releases per Atlas version, three of them noise, against the agreed design.

## Decision

Option 1. The expansion is the single definition of what a unit ships:

- `Package.releaseMembers()`; `releaseMembers(packages)` flattens a release in order. Member packages carry no `unit`.
- `initializeExternalRelease` writes the expanded packages with `releasedBy` on every member except the launcher. `ReleaseLedgerPackage` and its input gain the optional `releasedBy`; `parsePackages` validates it (another package, present, not itself covered, same versions); `parseOperations` and `configureProviderRelease` refuse a provider release for a covered package; `assertCompletionReady` skips covered packages. `RELEASE_LEDGER_SCHEMA_VERSION` stays 1: older ledgers have no `releasedBy` and parse unchanged.
- `ensureLedgerPlan` resolves registries for the expanded packages and configures provider releases for the logical ones.
- `createReleaseTags`, `assertReleaseTagsAvailable`, `prepareNpmArtifacts` (and thus `publishToNpm`) and the report's plan view use the expansion. Units are one node in `orderForRelease`, so their members stay together, launcher last.
- `resume.ts` groups ledger packages: a package with `releasedBy` joins its launcher; a launcher with covered members is looked up in `WorkspaceScanner.scan` (with the configured units) at the release commit after `checkoutReleaseCommitFromBase`, and must be a unit whose member names and files equal the recorded group in order; otherwise it refuses before any external operation. The logical package keeps the recorded versions.

## Acceptance criteria

- AC-1: the ledger lists unit members in order, launcher last, with `releasedBy` on the covered members, member tags and member npm operations; old ledgers parse.
- AC-2: ledger validation refuses every malformed `releasedBy` and a provider release for a covered member; completion needs provider releases only for uncovered packages.
- AC-3: a roll tags and pushes every member, refuses an existing member tag, reports members and member tags in a dry run, and creates one provider release for the launcher.
- AC-4: resume regroups members into their unit and completes; it refuses when the configured unit no longer matches the ledger.
- AC-5: releases without units are unchanged.

## Scope

Inside: `domain/Package.ts` (`releaseMembers`), `services/release-ledger/{types,validate,ledger}.ts` (`releasedBy`), `services/release/{ledger-plan,local-release,preflight,npm-artifacts,resume}.ts`, `services/release-report.ts`, and the two new test files.

Left alone: the prebuilt intake and how a unit's artifacts are made (next task: until then a unit's members are packed like ordinary packages), the workflow, docs and the repository's own config.

## Risks and open questions

- An older sisyphus cannot resume a ledger that records `releasedBy`; it refuses the unknown key and changes nothing, which is the safe failure. Only releases with units write the key.
- A person who edits `units` between a failed release and its resume gets the resume refusal and can restore the config or abort; resume never guesses a grouping.
