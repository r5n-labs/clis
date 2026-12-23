# Take release unit artifacts from prebuilt tarballs

## Problem

A release unit's members carry native binaries that only platform runners can build. The release job cannot build them, so it must publish tarballs packed from binaries that another job built, and it must keep every guarantee it gives a package it packs itself: the artifact is the member at the release version, made from the release commit without changing tracked source, recorded in the ledger before anything is published, and published so that the launcher never reaches the registry before every platform package it pins. Today `prepareNpmArtifacts` runs `release.build.command` in each member directory and `npm pack`s it, which for Atlas would publish platform packages without binaries.

## Context

- `release/npm-artifacts.ts` `prepareNpmArtifacts` prepares every artifact before anything is published, records each with `ledger.setArtifact` (which copies the `.tgz` into the ledger and records its integrity), and `publishToNpm` publishes the prepared list in order, stopping at the first failure; resume skips members whose npm operation completed and reconciles a started one.
- `prepareBuildOutputs` runs `release.build.root` once, after removing declared outputs; `assertSourceUnchanged` refuses when a build moved HEAD or changed tracked source; `validatePublishCommitBinding` ties the checkout to the recorded release commit.
- `session.getBuildConfig` resolves `release.build` once; its matcher decides which ignored files are build outputs (`assertDeclaredOutputsUntracked`, `validateRepositoryIgnoredInputs`, `cleanBuildOutputs`).
- `runBuildCommand(argv, cwd, context)` spawns a command and reports its tail on failure; it inherits the environment.
- A unit (`domain/ReleaseUnit.ts`) carries `prebuilt.command`, `prebuilt.tarballs` and optional `prebuilt.outputs`, validated by the config parser to stay under the unit root.
- Knowledge consulted: npm releases pack committed source only; a release that cannot be published must stop before the first irreversible step.

## Options

1. **Run the unit's command once inside `prepareNpmArtifacts` and match its tarballs to members.** The command packs from `SIS_PREBUILT_DIR`; sisyphus checks identity, pins and source integrity and records the tarballs like any artifact. Publishing, resume and reconciliation stay as they are.
2. **Let the workflow pack and hand sisyphus finished tarballs.** Sisyphus would trust files made outside its source checks; the version and pins would be checked against nothing sisyphus produced, and resume would depend on files outside the ledger.
3. **Pack members with `npm pack` after copying binaries in.** Sisyphus would need to know each unit's binary layout (file names, permissions, launcher tests), which belongs to the unit's own pack script.

## Decision

Option 1, in a new `release/unit-artifacts.ts` beside `npm-artifacts.ts`:

- `requirePrebuiltDirectory(unit)`: `SIS_PREBUILT_DIR` must name an existing directory; otherwise `Exit` `PrebuiltDirectoryMissing`. The preflight runs it for every unit with a public member when npm is on (release and publish-only scopes), so the dry run reports it.
- `prepareUnitArtifacts(session, unit, version)`, run when a public member has no artifact: binds the checkout to the release commit, validates publish sources, refuses tracked declared outputs, removes the unit's outputs, runs `prebuilt.command` from the repository root with `SIS_PREBUILT_DIR` set to the directory's absolute path (`runBuildCommand` gains an optional environment), refuses if source changed, then reads every `.tgz` in `prebuilt.tarballs` and refuses with `ReleaseUnitTarballMismatch` unless each public member without an artifact has exactly one tarball with its name and version, every tarball is a member at the version, and every packed pin of another member equals the version. Only then does it record each member's tarball with `ledger.setArtifact`.
- `prepareNpmArtifacts` keeps its loop over `releaseMembers(packages)` for access and registry checks and the prepared list, but makes missing artifacts per logical package: ordinary packages through the existing path (and `prepareBuildOutputs` only when one of them needs an artifact), units through `prepareUnitArtifacts`.
- `session.getBuildConfig` adds every configured unit's outputs (default `<tarballs>/**`) to the matcher, so tracked outputs are refused and ignored outputs are not inputs.

## Acceptance criteria

- AC-1: a unit's artifacts come from one run of its command with `SIS_PREBUILT_DIR`, matched by packed identity and recorded before publishing; no member build or `npm pack`, and the root build only for ordinary packages.
- AC-2: members publish in order, launcher last; a failure of the second platform member leaves the launcher pending, and resume publishes the rest without rerunning the command.
- AC-3: missing, duplicate and unexpected tarballs, wrong pins, a failing command and a command that changes source are refused before anything is recorded or published.
- AC-4: unit outputs are declared outputs, and the preflight and dry run refuse an npm release of a unit without `SIS_PREBUILT_DIR`.
- AC-5: releases without units are unchanged; the whole suite passes.

## Scope

Inside: `services/release/unit-artifacts.ts` (new), `services/release/npm-artifacts.ts`, `services/release/build-outputs.ts` (environment for `runBuildCommand`), `services/release/session.ts` (unit outputs in the matcher), `services/release/preflight.ts`, and the new test file with its helper.

Left alone: the workflow that builds binaries and sets `SIS_PREBUILT_DIR`, the bootstrap script and the docs (next task), and the repository's own config.

## Risks and open questions

- The command runs with the release job's environment, like `release.build` commands; it is configuration committed to the repository, reviewed like any build script.
- A unit's pack script may write more than tarballs; anything it writes outside `prebuilt.outputs` and outside ignored files shows up as changed source and refuses the release, which is the intended failure.
