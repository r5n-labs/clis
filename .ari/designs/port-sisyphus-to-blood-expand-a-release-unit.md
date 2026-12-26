# Port sisyphus to Blood: expand a release unit into its members

## Problem

The Blood sisyphus finds a release unit, moves its versions in lockstep and shows its members in the dry run, but refuses to release one with tags, npm, push or provider releases on: the ledger, the tags, npm preparation, resume and the provider plan still see the unit as one package, so a release would tag and publish only the launcher. The repository's own unit `atlas` (three platform packages and the launcher `@r5n/atlas`, packed from binaries that another job built) is exactly such a unit, so the Blood build cannot yet release this repository. TypeScript has done this since #213.

## Context

- TypeScript: `domain/Package.ts` (`releaseMembers`), `release-ledger/{types,validate,ledger}.ts` (`releasedBy`), `release/ledger-plan.ts` (`toLedgerPackages`, registries per member, provider releases per logical package), `release/local-release.ts` (`createReleaseTags`), `release/npm-artifacts.ts` and `release/unit-artifacts.ts`, `release/build-outputs.ts` (the environment argument of `runBuildCommand`), `release/unit-regroup.ts` and `release/resume.ts`. Its tests: `roll-release-unit-tags.test.ts`, `roll-release-unit-prebuilt.test.ts`, `release-ledger-unit.test.ts`.
- Already in Blood from the previous slice: `release_members(packages)` (one `Bumped` per member, no unit on them), used by the planned report, the predicted tags, the tag preflight and the npm preflight; `SIS_PREBUILT_DIR` checked in preflight; every unit's `prebuilt_outputs` in the session's build matcher; `pkg.unit` on the scanned package and on the packages of a prepared release.
- The abort, the rollback, the push, the push reconciliation, the visibility check and the report of a run with a ledger work from the ledger's packages and `releaseTags` or from the tags the run created, so they cover the members once the ledger and the tags do.
- `release_packages` steps receive the logical packages (`Bumped` with its unit), as TypeScript passes `Package[]`; each step expands them where TypeScript calls `releaseMembers`.
- `Child` is the environment of subprocesses; `child_env_var` reads one variable from it, or from the process when children inherit.
- No committed knowledge entry covers the Blood port of units; the TypeScript designs `tag-and-order-release-unit-members` and `take-release-unit-artifacts-from-prebuilt-tarballs` hold the reasons for `releasedBy` and for running the unit's command inside sisyphus.

## Options

1. Port the TypeScript shape: keep logical packages between the steps, expand at each boundary with `release_members`, mark covered ledger members with `releasedBy`, and regroup on resume. The ledger file stays the one both versions read, so either CLI resumes what the other recorded.
2. Expand once at the start of a release and pass members everywhere. Provider releases, changelogs, the commit body and the prebuilt run need the unit again, so the grouping would have to be rebuilt in several places, and it would differ from TypeScript in structure for no gain.
3. Let the workflow pack and publish units outside sisyphus. It gives up the ledger, the source checks and the at-most-once publication, and leaves the refusal in place.

## Decision

Option 1.

- `services/ledger/data.blood`: `LedgerPackage.released_by: Option<str>`, optional key `releasedBy` last in the package object, so the text equals TypeScript's; `parse_packages` ends with `validate_released_by` (another package, known, not itself covered, same versions, with the TypeScript messages); `parse_operations` refuses a provider release for a covered package before it checks `createRelease`, as TypeScript orders it; `assert_completion_ready` asks for provider releases only of packages without `releasedBy`. `configure_provider_release` in `handle.blood` refuses a covered package first.
- `services/ledger/plan.blood`: `ledger_packages` writes the members of each package with `releasedBy` on every member but the launcher; `ensure_ledger_plan` resolves the registry of every expanded member and still configures one provider release per logical package.
- `services/release/local_flow.blood`: `create_session_tags` tags the expanded members.
- `services/npm/unit_artifacts.blood` (new, from `unit-artifacts.ts`): `require_prebuilt_directory` moves here from the preflight; `prepare_unit_artifacts(session, unit package, members without an artifact)` binds the checkout to the release commit, validates the sources, refuses tracked declared outputs, removes the unit's outputs, refuses ignored inputs, runs `prebuilt.command` at the repository root with `SIS_PREBUILT_DIR` set to the absolute directory, refuses changed source (`Prebuilt command of release unit <id> changed repository source files: ...`), reads the `.tgz` files of `prebuilt.tarballs` in order, matches them to the members and records each with `set_artifact`. `match_unit_tarballs` is a pure function with the TypeScript refusals and the tag `ReleaseUnitTarballMismatch`.
- `services/npm/artifacts.blood`: `prepare_npm_artifacts` expands the packages, runs the root build only when a package outside every unit has no artifact, and in the loop prepares the whole unit at its first member without an artifact; access and registry checks and the prepared list stay per member, in order, so the launcher publishes last. `run_build_command` takes the environment of the command (`.None` for the `Child` one); a new `child_env_with(name, value)` in `services/git/git.blood` gives the `Child` environment, or a copy of the process's own, with one variable set, so a missing program still fails as a missing program.
- `require_prebuilt_directory` reads `SIS_PREBUILT_DIR` from the environment children get, resolves it as `path.resolve` does and follows a symbolic link to a directory, as Node's `stat` does; the previous slice used `lstat` and refused a link, which is a bug that a test now pins.
- `services/release/unit_regroup.blood` (new, from `unit-regroup.ts`): `ledger_bumped` for one recorded package and `regroup_release_units(cwd, data)`, which reads the configuration again after the release commit is checked out, finds the launchers (a package others are `releasedBy`, or the last member file of a configured unit), scans the workspace only when there is one, and gives each launcher the scanned unit when its members have the recorded names and files in order; otherwise it fails `ReleaseUnitChanged` with the TypeScript message and hint. `resume_steps` regroups after `validate_release_commit`, uses the grouped packages for every later step and looks at the expanded members for missing artifacts, and the result reports them.
- The preflight loses `UnitReleaseSupported`, and `docs/changes-from-ts.md` its row; `release_units` has no other caller and goes.
- Tests, with `units:` and `ledger:` prefixes. In process: the ledger (records, malformed `releasedBy`, covered provider release, completion, interoperability with the TypeScript module in both directions), the tarball matching, `require_prebuilt_directory`, a preparation per refusal mode, the regrouping and its refusal. Through the CLIs, on two lanes that compare Blood with TypeScript (report, tags, remote refs, manifests, uploads, `gh` calls): a full release with an ordinary package and a unit, a release whose second platform upload fails and its resume (one run of the pack command, launcher last), a rejected push with an abort and one with a resume, the `ReleaseUnitChanged` refusal, an existing member tag, the dry run with tags on, a missing `SIS_PREBUILT_DIR`, a tracked declared output, and publish-only of a prepared unit release. The publish registry stand-in gains a mode that refuses uploads of one named package. The fixture's pack command writes deterministic tarballs, so both lanes record the same integrity.
- Existing tests that assert the interim refusal now assert the release.

## Acceptance criteria

- AC-1: members in the ledger with `releasedBy`, its validation, completion and both-way interoperability.
- AC-2: member tags created, checked and pushed; one provider release per unit.
- AC-3: artifacts from one prebuilt run, matched, recorded, published launcher last, and every refusal before anything is recorded.
- AC-4: resume regroups and finishes, refuses a changed unit; abort removes every member tag.
- AC-5: refusal and row removed, complete unit releases equal to TypeScript, docs, layout table, file sizes, check and lint.

## Scope

Inside: `sisyphus/**` (`services/ledger`, `services/npm`, `services/release`, `services/git/git.blood`, `domain/unit.blood`, the test harnesses, `AGENTS.md`, `docs/changes-from-ts.md`) and this design. Left alone: `packages/**`, `tools/**` and `atlas/**` (locked), the workflows that build binaries and set `SIS_PREBUILT_DIR`, and the repository's own config.

## Risks and open questions

- `services/ledger/data.blood` has 913 lines; the change adds about 30, which keeps it under 1000. Splitting it is a separate change.
- A prebuilt tarball holds a native binary, so reading its manifest unpacks the whole archive in memory, up to the existing limit of 1 GiB, as TypeScript does.
- When the environment is inherited, `child_env_with` copies it as text, so a value that is not UTF-8 reaches the prebuilt command with U+FFFD, exactly as it reaches every inherited child of the Blood build today.
- The two-lane tests start many processes on a loaded machine; they carry their own long timeouts and stay few.
