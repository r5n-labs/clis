---
title: "Discover release units from the sisyphus config"
pack: "autonomous"
scope:
  - packages/sisyphus/src/**
  - packages/sisyphus/schema.json
  - packages/sisyphus/tests/services/release-unit-discovery.test.ts
  - packages/sisyphus/tests/commands/release-unit-config.test.ts
  - .ari/designs/discover-release-units-from-the-sisyphus-config.md
lock:
  - packages/sisyphus/tests/services/WorkspaceScanner.test.ts
  - packages/sisyphus/tests/services/CommitAnalyzer.test.ts
  - packages/sisyphus/tests/services/ChangelogGenerator.test.ts
  - packages/sisyphus/tests/services/dependency-graph.test.ts
  - packages/sisyphus/tests/commands/provider-config.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "`.sisyphus/config.json` accepts an optional `units` object, validated when the config loads, whose keys are unit ids of lowercase letters, digits and inner hyphens and whose values are `{ root, members, versionFiles, prebuilt: { command, tarballs, outputs? } }`: `root` is a repository-relative directory (no absolute path, backslash, empty, `.` or `..` segment); `members` is a non-empty array of distinct `<root>/.../package.json` paths, the launcher last; `versionFiles` is an array of `{ path, pattern }` whose path lies under `root` and whose pattern compiles as a JavaScript regular expression with exactly one capture group; `prebuilt.command` is a non-empty array of non-empty strings; `prebuilt.tarballs` is a directory under `root`; `prebuilt.outputs`, when given, is an array of globs under `root`. Every refusal throws `Exit` with `_tag` `InvalidConfig` and a message that names the failing path, such as `units.atlas.versionFiles[0].pattern must be a regular expression with exactly one capture group`; a config without `units` parses to `units` undefined and behaves as before"
    checks: [unit-config]
  - id: "AC-2"
    text: "`WorkspaceScanner.scan({ units })` adds one package per unit, named after its launcher (the last member's manifest name), with the launcher's version, manifest file and `private` flag, no workspace dependencies, `directory` equal to the unit root and `unit` holding the id, root, version files, prebuilt settings and every member's name, manifest and `private` flag in the configured order; member manifests are not packages of their own, and every caller that scans the workspace for a release, a stone, a check or a pull request passes the configured units. It throws `Exit` naming the unit and the path when a member manifest is missing or has no string `name` and `version`, when a member file or name is also a workspace package or a member of another unit, and when a unit's launcher name collides with a workspace package"
    checks: [unit-discovery]
  - id: "AC-3"
    text: "A commit that touches any file under a unit's root maps to the unit (its launcher name) in `CommitAnalyzer.analyze`, also when the file sits in a member directory or outside every member directory, and a commit outside the root does not; the unit's changelog entry is written to `<root>/<changelog.filename>` (not beside the launcher manifest), and `getChangelogFiles` names that file"
    checks: [unit-discovery]
  - id: "AC-4"
    text: "Members stay out of the dependents graph: `collectDependents` and `orderForRelease` see the unit as one node with no dependencies, a workspace package that depends on the launcher name through `workspace:` is its dependent as for any package, and `Package.applyStone` bumps the unit once from a stone that names its launcher"
    checks: [unit-discovery]
  - id: "AC-5"
    text: "Everything else behaves as before: the locked suites (WorkspaceScanner, CommitAnalyzer, ChangelogGenerator, dependency-graph, provider-config) pass unchanged, the other sisyphus service and command suites touched by this change pass, and `schema.json` documents `units`"
    checks: [unchanged]
checks:
  unit-config:
    run: bun test packages/sisyphus/tests/commands/release-unit-config.test.ts --timeout 60000
    expect: pass
    timeout: 300
  unit-discovery:
    run: bun test packages/sisyphus/tests/services/release-unit-discovery.test.ts --timeout 60000
    expect: pass
    timeout: 600
  unchanged:
    run: bun test packages/sisyphus/tests/services/WorkspaceScanner.test.ts packages/sisyphus/tests/services/CommitAnalyzer.test.ts packages/sisyphus/tests/services/ChangelogGenerator.test.ts packages/sisyphus/tests/services/dependency-graph.test.ts packages/sisyphus/tests/commands/provider-config.test.ts packages/sisyphus/tests/services/PullRequestAnalyzer.test.ts packages/sisyphus/tests/commands/version.test.ts packages/sisyphus/tests/commands/stone.test.ts --timeout 60000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check packages/sisyphus
  - bun run lint:size
budget:
  attempts: 4
---
The Atlas CLI is being rewritten in the Blood language and will ship as native binaries through npm, as esbuild does: a launcher package `@r5n/atlas` with exact-version `optionalDependencies` on one package per platform. Sisyphus versions only the workspace packages under `packages/*`, one manifest per package, so it cannot see `atlas/npm/*/package.json`, which live outside the workspaces, and would treat each as a package of its own if it could.

This task, the first of five, adds the "release unit": a named group of manifests under one root that releases as one stone with one changelog. It adds the `units` config with banditypes validation, the domain type, discovery in `WorkspaceScanner` (one package per unit, named after its launcher, the last member), and the routing that makes commits under the root map to the unit and its changelog land at `<root>/CHANGELOG.md`. Members never enter the package map, so they stay out of the dependents graph and `orderForRelease` sees one node. Later tasks add the lockstep version writer, the per-member tags and publish order, the prebuilt tarball intake and the release workflow; this task changes no release step. The repository's own `.sisyphus/config.json` gains no unit: `atlas/` is not on `develop` yet.

A reviewer verifies it with the two new suites: `tests/commands/release-unit-config.test.ts` (every accepted and refused shape, with exact messages and the `InvalidConfig` tag) and `tests/services/release-unit-discovery.test.ts` (discovery, refusals, commit mapping with real git, changelog location and the graph), and with the locked suites, which pass unchanged.
