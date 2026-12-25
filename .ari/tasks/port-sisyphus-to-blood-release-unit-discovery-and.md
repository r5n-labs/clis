---
title: "Port sisyphus to Blood: release unit discovery and lockstep versions"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-release-unit-discovery-and.md
lock:
  - packages/**
  - tools/**
  - atlas/**
depends: [port-sisyphus-to-blood-the-roll-command]
criteria:
  - id: "AC-1"
    text: "`units` in `.sisyphus/config.json` is parsed and refused as `config.ts` does (unit id pattern, repository-relative `root`, distinct member manifests under the root with the launcher last, `versionFiles` paths under the root whose pattern has exactly one capture group, `prebuilt` with a non-empty `command`, `tarballs` under the root and optional `outputs`), with the TypeScript messages and the `InvalidConfig` tag"
    checks: [units]
  - id: "AC-2"
    text: "The workspace scan adds one package per unit, named after its launcher, at the launcher's version and private flag, with no dependencies of its own, keeps the members out of the package map and refuses a missing or invalid member manifest and a member or launcher that is also a workspace package or a member of another unit, as `WorkspaceScanner.addUnits` does; every command that scans (`check`, `version`, `version --from-pr`, `roll`, `roll --pr`) passes the units"
    checks: [units, all]
  - id: "AC-3"
    text: "Commits under a unit's root map to the unit, its changelog is written at the root, stones naming the launcher bump the unit once, and workspace packages depending on the launcher are its dependents, ordered after it"
    checks: [units, all]
  - id: "AC-4"
    text: "The version writer moves every member version, every pin between members and every version file of a unit together after checking that they agree on the old version (`ReleaseUnitVersionMismatch` naming every disagreeing location otherwise, writing nothing), keeps each original for rollback, and treats the member manifests and version files as release-owned files for the release commit, `roll --pr` and the dirt checks; a roll refuses a unit out of lockstep before it changes anything, and publish-only refuses one whose files disagree with `currentRelease` through `ReleaseVersionMismatch`"
    checks: [units, all]
  - id: "AC-5"
    text: "Tests compare the Blood and TypeScript CLIs of this checkout on repositories with a unit (`check --json`, `version`, `roll --dry-run --json`, a local `roll --yes --json` and the refusals) and cover the writer directly, with no network; `sisyphus/docs/changes-from-ts.md` lists every deliberate difference, `sisyphus/AGENTS.md` lists the new files, every file stays under 1000 lines, and `blood check` and `blood lint` over `src/` report nothing"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint $(find src -type f -name '*.blood') 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  units:
    run: "sh sisyphus/scripts/test.sh -k 'units:'"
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
The tenth slice of the Blood rewrite of sisyphus, first part: the release units of #213 (config, discovery, commit and changelog routing, the dependents graph and lockstep version writing with its refusals). Expanding a unit into its members for tags, npm and the ledger, and prebuilt tarballs, follow in the next task. `packages/sisyphus` and `tools` are not touched.

Constraints. No network: registries, remotes and providers are local stand-ins in tests. A reviewer verifies it by running the checks.
