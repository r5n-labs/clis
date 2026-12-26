# Configuration and release model

[Sisyphus](../README.md) / Configuration and release model

## Configuration

`.sisyphus/config.json`, created by `init`, holds only the settings that differ from the defaults. An excerpt of the settings with their defaults; the built-in `pr.labelMapping` and commit-skip patterns are longer:

```json
{
  "$schema": "https://raw.githubusercontent.com/r5n-labs/clis/refs/heads/develop/sisyphus/schema.json",
  "single": false,
  "tag": "latest",
  "commit": {
    "author": "r5n-bot",
    "email": "r5n-bot@users.noreply.github.com",
    "message": "chore(release): {versions}"
  },
  "changelog": {
    "generate": true,
    "root": false,
    "append": false,
    "filename": "CHANGELOG.md",
    "packageHeader": "{emoji} {version} ({date})",
    "rootHeader": "{date} - {packages}"
  },
  "release": {
    "npm": false,
    "npmVisibilityTimeout": 0,
    "tags": false,
    "push": false,
    "createRelease": false
  },
  "commits": {
    "skip": {
      "authors": ["r5n-bot[bot]"],
      "messagePatterns": ["^chore\\(release\\):"]
    }
  },
  "pr": {
    "labelMapping": { "breaking": "major", "feature": "minor", "fix": "patch" },
    "skip": {
      "labels": ["sisyphus-release", "skip-stone"],
      "authors": ["r5n-bot[bot]"],
      "titlePatterns": ["^chore\\(release\\):"]
    }
  }
}
```

- `single` — version the root package instead of workspace packages
- `tag` — npm dist-tag used when publishing
- `commit` — release commit author/email and subject template; a valid `email` is required whenever `author` is set. The subject substitutes `{versions}` (`name@version` for up to three packages, public ones and the largest bumps first, then `+N more`), `{packages}` (every package name) and `{message}` (the stone titles joined with `; `, such as `Features; Bug fixes`). The default is `chore(release): {versions}`. The body lists every released package as `- name@version`, then the changes grouped under the `changelog.sections` headings, breaking changes first. Sisyphus recognises its own release commits by the subject template and that package list, so `version --from-commits` never turns them into stones
- `changelog` — `sections` maps conventional commit types (`feat`, `fix`, `breaking`, ...) to headings; `root` adds a combined root changelog; `packageHeader`/`rootHeader` support `{emoji}`, `{version}`, `{date}`, `{packages}`
- `changelog.append` — `false` (the default) writes each release entry above the previous ones, newest first; `true` writes it after them, oldest first. The file's title line stays at the top either way. Configs written by older versions of `init` contain `"append": true`, which was previously ignored and now produces oldest-first changelogs; set it to `false` to keep newest first
- `commits.skip` / `pr.skip` — filters for `version --from-commits` and `version --from-pr`
- `release` — defaults for the corresponding `roll` flags, plus `release.build` (see below)
- `release.npmVisibilityTimeout` — seconds to wait after npm publication for each released version to appear on its registry with the integrity of the packed artifact. npm can take minutes, occasionally much longer, to list a new version, so versions still missing after the timeout become report warnings rather than a failed release. `0` (the default) skips the check
- `dependents` — which manifest sections pull a dependent into a release (`kinds`) and whether dependents are always released or only when their published range no longer admits the new version (`updateInternal`)
- `ignore` — package names or globs that are never released; they are skipped when selecting packages, never pulled in as dependents, and never traversed through
  - Globs are those of `Bun.Glob`, here, in the declared build outputs and in the `workspaces` of the root `package.json`: `*` and `?` within a segment, `**` across segments, `[ab]`, `{a,b}`, and the extended groups `@(a|b)` (one of them), `!(a|b)` (none of them), `?(a)`, `*(a)` and `+(a)`
  - In `workspaces`, a pattern that starts with `!` always leaves packages out, `!(apps)/*` too: write `@(!(apps))/*` for every directory but `apps`. A pattern that finds packages is cut at each `/` first, so a group in it cannot hold one: list `packages/a` and `apps/b` instead of `@(packages/a|apps/b)`
- `provider` — the git hosting provider of `origin`; see [Self-hosted providers](#self-hosted-providers)
- `units` — release units that publish one product as several lockstep packages; see [Release units](#release-units)
- `sisyphusDir` / `stonesPath` — relocate the config directory or stone storage
- `lastStone`, `stones`, `currentRelease` — managed by the CLI; don't edit by hand

## Self-hosted providers

Sisyphus finds the git provider from the `origin` remote. It recognises `github.com`, `gitlab.com` and `bitbucket.org`, plus the CI server's own host: `CI_SERVER_HOST` in GitLab CI and the host of `GITHUB_SERVER_URL` in GitHub Actions. For GitHub Enterprise Server, self-managed GitLab outside its own CI, or an SSH host alias such as `git@github.com-work:org/repo.git`, name the provider; `version --from-pr`, `roll --pr`, `init --ci` and the provider releases of `roll` read this setting:

```json
{ "provider": { "type": "github", "host": "github.example.com" } }
```

```json
{ "provider": { "type": "gitlab", "host": "gitlab.example.com", "apiUrl": "https://gitlab.example.com/api/v4" } }
```

- `type` — `github` or `gitlab`; required
- `host` — the provider's web host, optionally with a port. It defaults to the host of `origin` (with the port of an HTTP remote), so set it for an SSH alias. It decides which pull request URLs belong to the repository, builds commit links, and is passed to `gh` (`--hostname`, `--repo <host>/<owner>/<repo>`)
- `apiUrl` — GitLab only: the REST API base. It defaults to `CI_API_V4_URL`, then `https://<host>/api/v4`. GitHub always goes through `gh`, which derives the API from the host, so `apiUrl` is refused there

A pull request URL from a different host than the repository's is refused before any stone is written.

`gh` sends `GH_TOKEN` and `GITHUB_TOKEN` only to `github.com` and `*.ghe.com`. A GitHub Enterprise Server host needs `gh auth login --hostname <host>` or a `GH_ENTERPRISE_TOKEN`, so the workflows from `init --ci` pass the job's token as both `GITHUB_TOKEN` and `GH_ENTERPRISE_TOKEN` and work on either.

## Stones

Each stone is a JSON file at `.sisyphus/stones/<id>.json`, safe to commit and review:

```json
{
  "id": "0001-741d2bed",
  "message": "feat: add auth",
  "description": "Optional longer notes",
  "minor": ["@org/auth"],
  "patch": ["@org/api"],
  "dependency": ["@org/app"]
}
```

Stones may also carry a `tag` (prerelease) and the `commits` they were generated from. `roll` merges every pending stone, keeping the highest bump per package. Every pending stone must agree on the prerelease tag, and a package cannot be both a snapshot and a normal release in one roll.

## Dependents

Selecting a package pulls in everything that depends on it, transitively, as a `dependency` bump. Propagation follows only `workspace:` protocol specifiers — a dependency declared with a plain version range is never treated as an internal edge, even when its name matches a workspace package. Edges come from the manifest sections listed in `dependents.kinds`; the default includes `devDependencies` because bundled packages inline their workspace dependencies at build time. Drop it when only the published manifest matters:

```json
{
  "dependents": {
    "kinds": ["dependencies", "optionalDependencies", "peerDependencies"],
    "updateInternal": "always"
  }
}
```

`updateInternal: "outOfRange"` releases a dependent only when its published range would no longer admit the new version — `workspace:*` is always invalidated, `workspace:^` survives a minor bump above 0.x, `workspace:~` survives a patch, and a literal `workspace:<range>` is never rewritten so it never triggers a release. Releases are ordered so a dependency is tagged and published before the dependent that pins it. Publication order follows runtime, optional and peer dependencies; development dependencies are removed from the published manifest and do not constrain that order.

When an untagged release graduates a prerelease package, selected prerelease dependents connected through the sections in `dependents.kinds` graduate with it. Excluded sections cannot cause a dependent to leave its prerelease channel.

## Prereleases

Pass `--tag` to `version` to open a prerelease channel. The base version is bumped first, so the prerelease always sorts above the last stable release:

| current | stone | result |
| --- | --- | --- |
| `1.0.0` | minor + `--tag beta` | `1.1.0-beta.0` |
| `1.1.0-beta.0` | patch + `--tag beta` | `1.1.0-beta.1` |
| `1.1.0-beta.1` | major + `--tag beta` | `2.0.0-beta.0` |
| `1.1.0-beta.1` | patch, no tag | `1.1.0` |

Omitting `--tag` leaves the channel and lands on the accumulated stable target. The npm dist-tag follows the channel, so prereleases never publish as `latest`. A single roll cannot publish stable and prerelease packages to npm together — the dist-tag applies to the whole release — so such a mix fails closed before anything is published. In practice, graduate the prerelease packages first or roll the two channels separately.

## Build

`roll` builds each package before packing it. By default that is `bun run build` in the package directory:

```json
{
  "release": {
    "build": {
      "command": ["bun", "run", "build"],
      "root": [["bun", "run", "build:dts"]],
      "outputs": ["packages/*/dist/**"]
    }
  }
}
```

`root` runs once at the repository root before the first package is packed — for declarations or bundles generated centrally. `command: []` disables the per-package build. `outputs` declares the gitignored paths the build writes: they are removed before the build and exempted from the guards that otherwise reject untracked and ignored files, while everything else stays rejected. A declared output that Git tracks is refused before any build runs. Commands are executed directly, never through a shell.

## Release units

A release unit ships one product as several npm packages that move in lockstep, the way esbuild does: a launcher package that lists one package per platform as exact-version `optionalDependencies`, and the platform packages, which hold native binaries that only their own platform builds. Declare it under `units`:

```json
{
  "units": {
    "atlas": {
      "root": "atlas",
      "members": [
        "atlas/npm/atlas-darwin-arm64/package.json",
        "atlas/npm/atlas-linux-x64/package.json",
        "atlas/npm/atlas-linux-arm64/package.json",
        "atlas/npm/atlas/package.json"
      ],
      "versionFiles": [{ "path": "atlas/package.blood", "pattern": "^\\s*version:\\s*\"([^\"]+)\"" }],
      "prebuilt": {
        "command": ["sh", "-c", "sh atlas/scripts/pack.sh --binaries \"$SIS_PREBUILT_DIR\""],
        "tarballs": "atlas/.build/npm/tarballs",
        "outputs": ["atlas/.build/**"]
      }
    }
  }
}
```

- The key is the unit's id: lowercase letters and digits, with single inner hyphens. `root` is a repository-relative directory, and every other path of the unit lies under it.
- `members` lists the member manifests, the launcher last. Members need not be workspaces, but none may also be a workspace package or a member of another unit.
- The unit is one package in every plan, named after its launcher: one stone, one changelog at `<root>/CHANGELOG.md`, and every commit that touches a file under `root` belongs to it. Its members stay out of the dependents graph.
- The version lives in every member's `version`, in every exact pin of one member by another, in any dependency section, and in each `versionFiles` entry, whose `pattern` is a regular expression (compiled with the `m` flag) whose first capture group holds the version and which matches its file exactly once. `roll` and `roll --pr` refuse a unit that is not in lockstep at its current version (`ReleaseUnitVersionMismatch`), then write the new version into every one of those places and commit them all. Publish-only refuses a unit whose files are not at the version of `currentRelease` (`ReleaseVersionMismatch`).
- A release tags every member (`<member>@<version>`) and publishes the members in the listed order, the launcher last, and makes one provider release, for the launcher. The ledger records each publish, so a publish that fails stops the release before the launcher, and `roll --resume` publishes the rest.
- `prebuilt` replaces the build and `npm pack` for the unit. An npm release removes the unit's `outputs` (by default `<tarballs>/**`), then runs `command` once at the repository root, without a shell, with `SIS_PREBUILT_DIR` set to the absolute path of the directory that the same environment variable names. It refuses when the command changed tracked files, then takes for each public member the one `.tgz` in `tarballs` whose packed `package.json` has the member's name and the release version and pins every other member at that version (`ReleaseUnitTarballMismatch` otherwise), and records the tarballs in the ledger before anything is published. `outputs` count as declared build outputs. Without `SIS_PREBUILT_DIR` naming a directory, an npm release of the unit stops in the preflight (`PrebuiltDirectoryMissing`); so do `--dry-run` and publish-only.
- In this repository, the `Release` workflow builds the binaries a release needs on native runners and passes them in through `SIS_PREBUILT_DIR`; see [`.github/AGENTS.md`](https://github.com/r5n-labs/clis/blob/develop/.github/AGENTS.md#releases).
