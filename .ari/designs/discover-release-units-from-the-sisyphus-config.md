# Discover release units from the sisyphus config

## Problem

The Atlas CLI is being rewritten in Blood and will ship as native binaries through npm, the way esbuild ships: `@r5n/atlas` is a POSIX `sh` launcher whose `optionalDependencies` pin `@r5n/atlas-darwin-arm64`, `@r5n/atlas-linux-x64` and `@r5n/atlas-linux-arm64` at exactly its own version. The four manifests live under `atlas/npm/*/package.json`, outside the root `workspaces`, and the version also lives in `atlas/package.blood`. Sisyphus, hydra, argus and ariadne will follow the same shape.

Sisyphus today versions only workspace packages, one manifest per package: `WorkspaceScanner` expands `workspaces` globs and nothing else, so it cannot see these manifests at all; if it could, it would treat each as an independent package with its own stone, changelog, dependents and tag. What the binaries need is one release unit: one stone and one changelog at `atlas/CHANGELOG.md`, every commit under `atlas/` counted for it, and the platform packages kept out of the dependents graph. This task adds the configuration and discovery of such units. It changes no release step yet: the lockstep version writer, per-member tags and publish order, the prebuilt tarball intake and the workflow follow in four later tasks.

## Context

- `src/services/WorkspaceScanner.ts` `scan({ filter, single })` builds `Map<name, Package>` from the root `package.json` `workspaces` (or the root package in single mode) and throws `Exit` on a duplicate name. It has no config access; it is called from `commands/check.ts`, `roll.ts`, `roll-pr.ts` (twice), `version.ts`, `version-from-pr.ts`, `services/prepared-release.ts`, `CommitAnalyzer.ts`, `PullRequestAnalyzer.ts` and `release/npm-artifacts.ts` (`getPublishContext`), each of which holds the `ConfigManager`.
- `src/domain/Package.ts` carries `name`, `version`, `file`, `workspaceDependencies`, `bump`, `tag`, `isPrivate`; `withBump` and `withVersions` copy every field through `toOptions`.
- Paths are derived from `dirname(pkg.file)` in `src/utils.ts` `buildPackagePathMap` (commit and pull-request mapping, used by `CommitAnalyzer` and `PullRequestAnalyzer`), `ChangelogGenerator.plan` (the changelog file) and `release/commit-meta.ts` `getChangelogFiles` (the files a release commits and `roll --pr` stages).
- `src/commands/config.ts` validates the whole config with banditypes (`field(path, expected, cast)` throws `Exit` with `_tag` `InvalidConfig`), and `ConfigManager` deep-merges the file over `SISYPHUS_DEFAULT_CONFIG`. Optional sections (`provider`, `currentRelease`) are absent from the defaults, so a config that never names them is written back unchanged.
- `dependency-graph.ts` `collectDependents` and `orderForRelease` work on the package map and `workspaceDependencies` (`workspace:` specifiers only).
- `packages/sisyphus/schema.json` documents the config for editors.
- Knowledge consulted:
  - sisyphus-releases-a-package-for-any: any commit touching a package's files releases it; the unit must inherit this for every file under its root.
  - mutation-checks-of-git-or-release: release tests stay inside their fixtures through `process.chdir`; the new tests follow the existing fixture helpers.
  - never-check-out-an-older-commit: unrelated to discovery, but the reason the scanner must stay a pure function of the checkout it runs in.

## Options

1. **Units as config, discovered by the scanner as one package each.** `units.<id> = { root, members, versionFiles, prebuilt }`; the scanner reads the member manifests and adds one `Package` named after the launcher, carrying a `unit` descriptor, with `directory` = root. Everything that works on names (stones, dependents, order, changelog, reports, `currentRelease`) sees one node for free; the few places that need the members (manifest writes, tags, npm) expand them explicitly in later tasks. Cost: `Package` grows an optional field and a `directory` getter, and the scanner needs the units passed in.
2. **Members as ordinary packages plus a "lockstep group" constraint.** Add every manifest to the package map and force equal bumps across a group. Every place that walks packages (changelogs, stones, dependents, order, provider releases, commit mapping) would need group awareness to avoid four changelogs, four provider releases and platform packages as dependents; the stone would have to list four names. Much larger surface, and every bug leaks a platform package into the graph.
3. **A separate release path for binaries outside sisyphus** (a script that bumps and publishes the four packages). Duplicates the ledger, resume, tags and provider logic that sisyphus already makes safe, and gives the repository two release mechanisms.

## Decision

Option 1. The unit is a single node everywhere a release is planned, which is exactly the behaviour wanted (one stone, one changelog, one node in the graph), and member expansion is confined to the handful of steps that touch manifests or the registry. Concretely:

- `types.ts`: `ReleaseUnitConfig = { root; members: string[]; versionFiles: { path; pattern }[]; prebuilt: { command: string[]; tarballs: string; outputs?: string[] } }`, `SisyphusConfig.units?: Record<string, ReleaseUnitConfig>`; not in the defaults, so configs without units are written back as before.
- `config.ts`: a `units` banditype that walks the record so every message names `units.<id>...`: id pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` (it becomes an artifact name in CI), repository-relative paths without `..`, members under the root ending in `/package.json` and distinct, version files under the root with a pattern that compiles and has exactly one capture group (`new RegExp(`${pattern}|`).exec("").length - 1`), a non-empty prebuilt argv, tarballs and outputs under the root.
- `domain/ReleaseUnit.ts`: `ReleaseUnit = { id; root; members: { name; file; isPrivate }[]; versionFiles; prebuilt }`. `Package` gains `unit?` (kept by `toOptions`) and `get directory()` (`unit.root`, else the manifest's directory).
- `WorkspaceScanner.scan({ filter, single, units })` scans the workspaces as before, then adds each unit: reads every member manifest (`name`, `version` strings, `private` boolean), refuses missing or invalid manifests, member files or names that are workspace packages or members of another unit, and a launcher name that collides; the unit package takes the launcher's name, version, file and private flag and no workspace dependencies. Every caller passes `config.get("units")`.
- `buildPackagePathMap`, `ChangelogGenerator` and `getChangelogFiles` use `pkg.directory`.
- `schema.json` documents `units`.

## Acceptance criteria

- AC-1: the `units` config is optional and validated when it loads; each refused shape throws `InvalidConfig` with a message naming the path.
- AC-2: the scanner adds one package per unit, named after the launcher, with its version, file, private flag, root directory and member list in order; members are not packages; every scan caller passes the units; invalid or colliding members are refused.
- AC-3: commits under the root map to the unit, commits outside do not, and the unit's changelog is `<root>/<changelog.filename>`.
- AC-4: members stay out of the dependents graph and the unit is one node in `collectDependents`, `orderForRelease` and `applyStone`.
- AC-5: the locked and related suites pass unchanged and `schema.json` documents `units`.

## Scope

Inside: `packages/sisyphus/src/types.ts`, `commands/config.ts`, `domain/ReleaseUnit.ts` (new), `domain/Package.ts`, `domain/index.ts`, `services/WorkspaceScanner.ts` and its callers (`commands/check.ts`, `roll.ts`, `roll-pr.ts`, `version.ts`, `version-from-pr.ts`, `services/prepared-release.ts`, `CommitAnalyzer.ts`, `PullRequestAnalyzer.ts`, `release/npm-artifacts.ts`), `utils.ts`, `ChangelogGenerator.ts`, `release/commit-meta.ts`, `schema.json`, and the two new test files.

Left alone: every release step (versions are still written to the launcher manifest only, tags and npm still act on the unit as one package), the ledger, the workflows, the docs (the last task documents the whole feature) and the repository's own `.sisyphus/config.json`.

## Risks and open questions

- Between this task and the next, a unit that is rolled would only write the launcher's version. No repository config declares a unit until all five tasks have landed, so no release can hit that window.
- Requiring version files, tarballs and outputs to lie under the root keeps a unit self-contained and makes every file it writes map to it; a future unit that needs a file elsewhere would need that rule relaxed.
- In single-package mode units are still added beside the root package; the root package's directory `.` then also matches files under the unit root, as it already matches every file.
