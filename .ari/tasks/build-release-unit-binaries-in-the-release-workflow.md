---
title: "Build release unit binaries in the release workflow"
pack: "autonomous"
scope:
  - .github/workflows/release.yml
  - .github/workflows/ci.yml
  - .github/AGENTS.md
  - tools/github/blood/action.yml
  - tools/AGENTS.md
  - tools/scripts/release-units.ts
  - tools/scripts/release-units.test.ts
  - tools/scripts/release-workflow-units.test.ts
  - tools/scripts/npm-bootstrap-placeholder.ts
  - tools/scripts/npm-bootstrap-placeholder.test.ts
  - tools/scripts/workflows.test.ts
  - tools/scripts/repository-guide.test.ts
  - packages/sisyphus/README.md
  - packages/sisyphus/AGENTS.md
  - packages/sisyphus/docs/configuration.md
  - packages/sisyphus/docs/github-actions.md
  - .ari/designs/build-release-unit-binaries-in-the-release-workflow.md
lock:
  - tools/scripts/blood-install.test.ts
depends: [take-release-unit-artifacts-from-prebuilt-tarballs]
criteria:
  - id: "AC-1"
    text: "`bun tools/scripts/release-units.ts plan`, run at the repository root, reads `.sisyphus/config.json` and appends `released`, `units` and `binaries` to `$GITHUB_OUTPUT`: one plan per unit whose launcher (the `name` of its last member manifest) is a package of `currentRelease`, with `unit`, `root`, `launcher`, `version` (the release's `newVersion`) and `platforms` (every other member's name after `<launcher>-`), and one binary job per unit and platform with `unit`, `root`, `platform`, `runner` (`darwin-arm64` on `macos-15`, `linux-x64` on `ubuntu-24.04`, `linux-arm64` on `ubuntu-24.04-arm`) and `budget` 1572864. Without a released unit `released` is `false` and both lists are `[]`; a platform member whose suffix has no runner fails with exit 1 and a message naming the unit and the member"
    checks: [release-units]
  - id: "AC-2"
    text: "`bun tools/scripts/release-units.ts verify <artifacts> <binaries> <commit>` requires, for every planned unit and platform, `<artifacts>/<unit>-<platform>/<unit>-<platform>` and the sidecar `<unit>-<platform>.json` beside it, whose `sha` is the commit and whose `sha256` is the binary's SHA-256; it copies each binary to `<binaries>/<unit>-<platform>` with mode 0755 and exits 0, and otherwise prints one `::error title=Release unit binaries::<unit>-<platform>: <problem>` line per failing binary and exits 1"
    checks: [release-units]
  - id: "AC-3"
    text: "`release.yml` gains a `plan` job (ubuntu-latest, `contents: read`, the release condition) that checks out the release commit without credentials, sets up Bun and exposes the plan step's `released`, `units` and `binaries`, and a `binaries` job that needs `plan`, runs only when `released` is `true`, takes its matrix from `binaries`, runs on the job's `runner` with `contents: read` and no environment, checks out the release commit without credentials, installs Blood through `./tools/github/blood` for `<root>/package.blood`, runs `<root>/scripts/test.sh`, `<root>/scripts/launcher-test.sh` and `<root>/scripts/build-release.sh` in that order, fails with `::error title=Binary size::` above the job's budget, writes the sidecar `{\"sha\":\"<GITHUB_SHA>\",\"sha256\":\"<digest>\"}` and uploads the binary and sidecar as the artifact `<unit>-<platform>`; run scripts receive expressions only through `env`. The `release` job needs `release-source`, `plan` and `binaries` and runs under the release condition when the run is not cancelled, `release-source` and `plan` succeeded and `binaries` succeeded or was skipped; when a unit is released it downloads the run's artifacts, runs `verify` against `$GITHUB_SHA` and exports `SIS_PREBUILT_DIR` before it publishes, with the publish commands unchanged"
    checks: [workflows]
  - id: "AC-4"
    text: "`tools/github/blood` takes an optional `package` input, default `atlas/package.blood`, and reads the pinned `toolchain` from it; the `Blood` CI job and the Blood install tests are unchanged. `Ariadne Verify` installs npm 11 the way `Linux Tests` does, before it verifies, because the sisyphus release checks of this pull request's tasks pack and publish with npm"
    checks: [workflows]
  - id: "AC-5"
    text: "`bun tools/scripts/npm-bootstrap-placeholder.ts <name> [--dry-run]` exits 2 with its usage unless given exactly one name; exits 1 for a name outside `@r5n/`, for a name the registry already has (`<name> already exists on the registry; configure its trusted publisher instead`) and when `npm view` fails for another reason; otherwise publishes a `0.0.0` placeholder (public access, `repository` `git+https://github.com/r5n-labs/clis.git`) from a temporary directory with `npm publish --tag bootstrap --access public --ignore-scripts`, deprecates `<name>@0.0.0` with `Placeholder for trusted publishing; install a released version of <name>`, and prints the trusted-publisher settings (GitHub Actions, `r5n-labs`, `clis`, `release.yml`, environment `release`). With `--dry-run` it runs `npm publish --dry-run` and deprecates nothing. Tested with the real npm against a local registry"
    checks: [bootstrap]
  - id: "AC-6"
    text: "The guides describe it: `packages/sisyphus/docs/configuration.md` has a `Release units` section with the config shape and the lockstep, tag, order, provider-release and prebuilt rules; the sisyphus README links it; `packages/sisyphus/AGENTS.md` names the unit modules of the release path; `.github/AGENTS.md` describes the `plan` and `binaries` jobs, `SIS_PREBUILT_DIR`, the bootstrap script and the npm 11 step of `Ariadne Verify`; `tools/AGENTS.md` lists the two scripts"
    checks: [guides]
checks:
  release-units:
    run: bun test tools/scripts/release-units.test.ts --timeout 60000
    expect: pass
    timeout: 300
  workflows:
    run: bun test tools/scripts/release-workflow-units.test.ts tools/scripts/workflows.test.ts tools/scripts/blood-install.test.ts --timeout 60000
    expect: pass
    timeout: 900
  bootstrap:
    run: bun test tools/scripts/npm-bootstrap-placeholder.test.ts --timeout 60000
    expect: pass
    timeout: 300
  guides:
    run: bun test tools/scripts/repository-guide.test.ts --timeout 60000 && grep -q "^## Release units" packages/sisyphus/docs/configuration.md && grep -q "SIS_PREBUILT_DIR" .github/AGENTS.md && grep -q "npm-bootstrap-placeholder.ts" .github/AGENTS.md && grep -q "release-units.ts" tools/AGENTS.md && grep -q "unit-artifacts" packages/sisyphus/AGENTS.md && grep -q "Release units" packages/sisyphus/README.md
    expect: pass
    timeout: 300
  build:
    run: bun run build
    expect: pass
    timeout: 1200
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 4
---
Tasks 1 to 4 taught sisyphus to release a unit whose platform packages are packed from prebuilt binaries, given `SIS_PREBUILT_DIR`. This task builds those binaries in the release workflow and hands them over, so that merging a release PR that bumps Atlas publishes the four Atlas packages from `release.yml` (where npm trusted publishing is tied to the file name), and gives a person the one-time step npm needs before trusted publishing can publish a new package name.

A `plan` job reads `currentRelease` and the configured units with a small script, a `binaries` matrix builds and tests each released unit on its native runner with the pinned Blood (the existing `tools/github/blood` action, which gains a `package` input so later Blood units can pin their own toolchain) and uploads each binary with a sidecar naming the commit and digest, and the `release` job checks every sidecar against the release commit before it exports `SIS_PREBUILT_DIR` and publishes as before. `tools/scripts/npm-bootstrap-placeholder.ts` reserves a new package name with a deprecated `0.0.0` under the `bootstrap` dist-tag and prints the trusted-publisher settings. `Ariadne Verify` gets npm 11 because the contracts of this pull request's earlier tasks pack and publish with npm.

`build` keeps every CLI building after the merge of `develop`, and the guides change only the sentences this work owns. `actionlint` is not installed on this machine; it is run from a scratch Go cache and reported, and GitHub rejects an invalid workflow when the pull request runs.

A reviewer verifies it with the checks: `release-units.test.ts` runs the script on fixture repositories, `release-workflow-units.test.ts` pins the jobs from the parsed YAML and runs the binary step's script with a stand-in `build-release.sh`, `npm-bootstrap-placeholder.test.ts` runs the script with the real npm against a local registry, and the guides check greps the guides.
