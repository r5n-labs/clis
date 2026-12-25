---
title: "Port sisyphus to Blood: expand a release unit into its members"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-expand-a-release-unit.md
lock:
  - packages/**
  - tools/**
  - atlas/**
depends: [port-sisyphus-to-blood-release-unit-discovery-and]
criteria:
  - id: "AC-1"
    text: "The ledger of a unit release records every member in configured order, the launcher last, with `releasedBy` naming the launcher on every other member, one tag per member and one npm operation and registry per public member; a malformed `releasedBy` and a provider release for a covered member are refused with the TypeScript messages, completion needs a provider release only for packages without `releasedBy`, a ledger without units stays free of the key, and each CLI loads the ledger the other wrote"
    checks: [ledger, all]
  - id: "AC-2"
    text: "A roll creates, checks and pushes the tag of every member at the release commit, refuses an existing member tag before it changes any file (`ReleaseTagExists`), and creates one provider release per unit, for its launcher"
    checks: [units, all]
  - id: "AC-3"
    text: "The npm artifacts of a unit come from one run of its `prebuilt.command` at the repository root with `SIS_PREBUILT_DIR` set to the absolute directory, after its outputs are cleaned and without building or packing a member; the tarballs are matched by packed identity and recorded before anything is published, the launcher publishes last, and missing, duplicate and foreign tarballs, a stale member pin (`ReleaseUnitTarballMismatch`), a failing command, a command that changes source and a tracked file under the declared outputs are refused with the TypeScript messages before anything is recorded or published"
    checks: [units, all]
  - id: "AC-4"
    text: "Resume regroups the recorded members into the unit that the configuration at the release commit declares, publishes what is left without packing again, pushes every member tag and completes, and refuses with `ReleaseUnitChanged` when that unit no longer has the recorded members; abort discards the release commit and every member tag"
    checks: [units, all]
  - id: "AC-5"
    text: "The refusal of unit releases with tags, npm, push or provider releases is gone from the preflight and from `sisyphus/docs/changes-from-ts.md`, a new release and a publish-only release of a unit with everything on complete as TypeScript does (same report, tags, uploads, provider calls and files, with no network), the docs list every deliberate difference, `sisyphus/AGENTS.md` lists the new files, every file stays under 1000 lines, and `blood check` and `blood lint` over `src/` report nothing"
    checks: [blood, units, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint $(find src -type f -name '*.blood') 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  units:
    run: "sh sisyphus/scripts/test.sh -k 'units:'"
    expect: pass
    timeout: 3000
  ledger:
    run: "sh sisyphus/scripts/test.sh -k 'ledger:'"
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
The tenth slice of the Blood rewrite of sisyphus, second part: the release units of #213 expanded into their members for tags, the durable ledger, npm artifacts from prebuilt tarballs, publishing, resume, abort and provider releases, so the Blood build can release the repository's own unit `atlas`. `packages/sisyphus`, `tools` and `atlas` are not touched.

Constraints. No network: registries, remotes and providers are local stand-ins in tests. A reviewer verifies it by running the checks.
