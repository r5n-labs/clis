---
title: "Take release unit artifacts from prebuilt tarballs"
pack: "autonomous"
scope:
  - packages/sisyphus/src/**
  - packages/sisyphus/tests/commands/roll-release-unit-prebuilt.test.ts
  - packages/sisyphus/tests/helpers/release-unit.ts
  - .ari/designs/take-release-unit-artifacts-from-prebuilt-tarballs.md
lock:
  - packages/sisyphus/tests/services/release-orchestrator-npm.test.ts
  - packages/sisyphus/tests/services/build-outputs.test.ts
  - packages/sisyphus/tests/services/release-registry-precheck.test.ts
  - packages/sisyphus/tests/commands/roll-npm-visibility.test.ts
  - packages/sisyphus/tests/commands/roll-release-unit-tags.test.ts
  - packages/sisyphus/tests/services/release-ledger-unit.test.ts
depends: [tag-and-order-release-unit-members]
criteria:
  - id: "AC-1"
    text: "An npm release of a unit never runs `release.build.command` in a member directory and never runs `npm pack` on a member: it removes the unit's declared outputs (`prebuilt.outputs`, by default `<prebuilt.tarballs>/**`), runs `prebuilt.command` once from the repository root with `SIS_PREBUILT_DIR` set to the absolute path of the directory the environment names, checks that the command left the release commit and every tracked source untouched, and then takes, for every public member without an artifact, the one `.tgz` in `prebuilt.tarballs` whose packed `package.json` has the member's name and the unit's new version, recording it with `ledger.setArtifact`. `release.build.root` commands run only when an ordinary package needs an artifact"
    checks: [unit-prebuilt]
  - id: "AC-2"
    text: "Members publish in their configured order with the launcher last, each only after every member before it has published; when the registry rejects the second platform member, the release stops with the first member published, the second started and the launcher still pending, and `sis roll --resume` publishes the second member and then the launcher without running `prebuilt.command` again"
    checks: [unit-prebuilt]
  - id: "AC-3"
    text: "The intake refuses, before anything is recorded or published, with `Exit` tag `ReleaseUnitTarballMismatch` and a message naming the unit and the tarballs directory: a member with no matching tarball (`Release unit <id> produced no tarball for <name>@<version> in <tarballs>`), a member with more than one (`Release unit <id> produced <n> tarballs for <name>@<version> in <tarballs>`), a tarball that is no member at the unit's version (`Release unit <id> produced <file>, which is not a member at <version>`), and a packed manifest whose pin of another member differs from the unit's version (`Release unit <id> packed <name> with <kind>.<member> at <found>, expected <version>`). A command that fails, or that changes tracked source, refuses with the command's context and nothing is published"
    checks: [unit-prebuilt]
  - id: "AC-4"
    text: "The unit's declared outputs join the release's build outputs: the preflight refuses tracked files under them (`Declared build output <path> is tracked by Git`) and ignored files under them are not reported as ignored build inputs. When an npm release includes a unit with a public member, the preflight, and so `sis roll --dry-run`, refuses unless `SIS_PREBUILT_DIR` names an existing directory, with `_tag` `PrebuiltDirectoryMissing`, the message `Release unit <id> needs SIS_PREBUILT_DIR to name a directory of prebuilt binaries` and the hint `Download the unit's binaries and export SIS_PREBUILT_DIR before publishing`; the check runs for publish-only as well"
    checks: [unit-prebuilt]
  - id: "AC-5"
    text: "Releases without units behave as before: the locked suites and the whole sisyphus suite pass"
    checks: [unchanged, sisyphus]
checks:
  unit-prebuilt:
    run: bun test packages/sisyphus/tests/commands/roll-release-unit-prebuilt.test.ts --timeout 60000
    expect: pass
    timeout: 1200
  unchanged:
    run: bun test packages/sisyphus/tests/services/release-orchestrator-npm.test.ts packages/sisyphus/tests/services/build-outputs.test.ts packages/sisyphus/tests/services/release-registry-precheck.test.ts packages/sisyphus/tests/commands/roll-npm-visibility.test.ts packages/sisyphus/tests/commands/roll-release-unit-tags.test.ts packages/sisyphus/tests/services/release-ledger-unit.test.ts --timeout 60000
    expect: pass
    timeout: 1800
  sisyphus:
    run: bun test packages/sisyphus/tests/ci packages/sisyphus/tests/commands packages/sisyphus/tests/domain packages/sisyphus/tests/utils.test.ts packages/sisyphus/tests/services/[!R]*.test.ts packages/sisyphus/tests/services/ReleaseSource.test.ts --timeout 60000
    expect: pass
    timeout: 3600
invariants:
  - bun check
  - bun biome check packages/sisyphus
  - bun run lint:size
budget:
  attempts: 4
---
Task `tag-and-order-release-unit-members` made a unit's members separate npm operations in the ledger, but their artifacts are still made like those of any package: `release.build.command` in each member directory, then `npm pack`. A unit's members carry native binaries that only the platform runners can build, so a release cannot make them: it must take tarballs that were packed elsewhere (for Atlas, `atlas/scripts/pack.sh --binaries "$SIS_PREBUILT_DIR"` writes `atlas/.build/npm/tarballs/*.tgz`) and still guarantee what it guarantees for a package it packs itself: the tarball is the member at the release version, built from the release commit without changing tracked source, recorded in the ledger before anything is published, and published in an order where the launcher never reaches the registry before every platform package.

This task runs a unit's `prebuilt.command` once per release with `SIS_PREBUILT_DIR`, matches the tarballs it writes to the members by packed name and version, records them with `ledger.setArtifact`, and publishes them in member order, launcher last; the per-package ledger already stops at the first failure, so a resume finishes the remaining members. The unit's outputs join the declared build outputs, and the preflight (and so the dry run and publish-only) refuses an npm release of a unit without a prebuilt directory.

The `sisyphus` check runs the whole sisyphus suite except `tests/services/ReleaseLedger.test.ts`, whose two live-lock-owner tests fail on this machine before any change of this branch; CI runs that file in its own test job.

A reviewer verifies it with `tests/commands/roll-release-unit-prebuilt.test.ts` (real git, a real `npm pack` inside the fixture's pack script and a fake registry: the order, a failure of the second platform member and its resume, every intake refusal, the outputs and the prebuilt-directory preflight), and with the locked suites and the whole suite.
