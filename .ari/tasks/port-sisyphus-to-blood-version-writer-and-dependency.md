---
title: "Port sisyphus to Blood: version writer and dependency graph"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-version-writer-and-dependency.md
lock:
  - packages/sisyphus/**
  - packages/core/**
depends: [port-sisyphus-to-blood-versions-stones-commit-analysis]
criteria:
  - id: "AC-1"
    text: "Dependents propagate as `collectDependents` in `packages/sisyphus/src/services/dependency-graph.ts` does, with every case of its `collectDependents` and `isRangeInvalidated` tests in `tests/services/dependency-graph.test.ts` ported: through the whole chain in name order, seeded packages left out, a diamond reported once, cycles terminating, only the sections in `dependents.kinds`, never through or from an ignored package (exact names and globs), only workspace dependencies, `updateInternal: outOfRange` keeping in-range `workspace:^`/`workspace:~` dependents out while `workspace:*` follows any change, prerelease packages invalidating only the `workspace:*`, `workspace:^` and `workspace:~` aliases, and the caret, tilde and 0.x rules of `isRangeInvalidated`"
    checks: [graph]
  - id: "AC-2"
    text: "Release order behaves as `orderForRelease` does (its tests ported): dependencies before dependents ignoring `devDependencies` and packages outside the release set, unrelated packages in name order, and cycles broken by forcing the package of a cycle with no outside unreleased dependency that blocks the most dependents, reported in `cycle`, each package emitted once and an acyclic package behind a cycle never forced"
    checks: [graph]
  - id: "AC-3"
    text: "Ignore rules and release planning behave as `isIgnoredPackage`, `excludeIgnored`, `excludeIgnoredFromStone` and `services/release-plan.ts` (`stripIgnoredFromStones`, `explainEmptyRelease`, `predictStoneVersions`) do, with `tests/services/release-plan.test.ts` ported except `buildReleasePrTitle`, which comes with the roll plan; and a commit group becomes stone data as `CommitAnalyzer.buildStoneData` does (the group's bump, packages, commits, dependents from `collectDependents`, message and tag)"
    checks: [graph]
  - id: "AC-4"
    text: "New versions are written as `services/PackageUpdater.ts` with `@r5n/cli-core`'s `updateJson` writes them (`tests/services/PackageUpdater.test.ts` ported against real files): only the top-level `version` value changes and every other byte is kept (tabs, compact one-line manifests, CRLF, nested or array `version` strings, escaped neighbours), a missing version is inserted with the manifest's own separator and colon spacing, duplicate keys (including escaped spellings of `version`) collapse to the effective last one as `updateJson` does, the new version is checked with `requireSemver`'s message naming `write the new version of <name>`, a manifest that is not valid JSON is refused naming it, and a rollback restores each file's original bytes"
    checks: [writer]
  - id: "AC-5"
    text: "`sisyphus/docs/changes-from-ts.md` lists every deliberate difference this slice makes, `sisyphus/AGENTS.md` lists the new files and test areas (`graph:`, `writer:`), every file stays under 1000 lines, and `blood check` and `blood lint` report nothing in Sisyphus's own files"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint *.blood
    expect: pass
    timeout: 1200
  graph:
    run: "sh sisyphus/scripts/test.sh -k graph:"
    expect: pass
    timeout: 1200
  writer:
    run: "sh sisyphus/scripts/test.sh -k writer:"
    expect: pass
    timeout: 1200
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
The third slice of the Blood rewrite of sisyphus: how a release spreads through the workspace and how new versions reach the manifests. Dependent propagation and release order from `services/dependency-graph.ts`, the ignore rules, the release-plan helpers that strip ignored packages and predict versions, stone data built from commit groups, and the format-preserving version writer. The roll plan, its PR title and summaries come with the roll slice. `packages/sisyphus` is not touched.

Constraints. Keep the TypeScript orders, messages and bytes written, because both versions must plan the same release and leave the same manifests during the transition. Tests build packages in memory or in temporary directories.

A reviewer verifies it by running the checks and comparing the Blood tests with the TypeScript tests named in each criterion.
