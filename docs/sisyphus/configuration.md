# Configuration and release model

[Sisyphus](../../pkg/sisyphus/README.md) / Configuration and release model

## Configuration

Sisyphus reads `.sisyphus/config.json` in the current directory, which must be the root of the repository. `sis init` creates it with only the settings that differ from the defaults. The [schema](../../pkg/sisyphus/schema.json) that `$schema` names gives editors completion and checks. These are all settings with their defaults:

```json
{
  "$schema": "https://raw.githubusercontent.com/r5n-labs/clis/refs/heads/develop/pkg/sisyphus/schema.json",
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
    "rootHeader": "{date} - {packages}",
    "sections": {
      "breaking": "Breaking changes",
      "build": "Build",
      "chore": "Chores",
      "ci": "CI",
      "dependencies": "Dependency updates",
      "docs": "Documentation",
      "feat": "Features",
      "fix": "Bug fixes",
      "other": "Other changes",
      "perf": "Performance",
      "refactor": "Refactoring",
      "style": "Styling",
      "test": "Tests"
    }
  },
  "release": {
    "npm": false,
    "npmVisibilityTimeout": 0,
    "tags": false,
    "push": false,
    "createRelease": false,
    "build": { "command": ["bun", "run", "build"], "root": [], "outputs": [] }
  },
  "dependents": {
    "kinds": ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"],
    "updateInternal": "always"
  },
  "ignore": [],
  "commits": {
    "breakingBelowOne": "minor",
    "skip": {
      "authors": ["r5n-bot[bot]"],
      "messagePatterns": ["^chore\\(release\\):", "^chore: add stone"]
    }
  },
  "pr": {
    "labelMapping": {
      "breaking": "major",
      "breaking-change": "major",
      "bug": "patch",
      "chore": "patch",
      "docs": "patch",
      "enhancement": "minor",
      "feature": "minor",
      "fix": "patch"
    },
    "skip": {
      "labels": ["sisyphus-release", "skip-stone"],
      "authors": ["r5n-bot[bot]"],
      "titlePatterns": ["^chore\\(release\\):"]
    }
  },
  "sisyphusDir": ".sisyphus"
}
```

The file is merged over these defaults: an object adds to the default object key by key, so your own `labelMapping` keeps the built-in labels, and a list or value replaces the default. A setting of the wrong type stops the command. An unknown key is ignored with a warning on stderr naming its path and, when one is close, the key that was probably meant; this lets an older pinned sisyphus read the config of a newer one. Objects whose keys you choose (`changelog.sections`, `pr.labelMapping` and `units`) are not checked at that level, but the members of a unit are. `$schema`, `lastStone` and `currentRelease` are known settings.

- `single` — version the root package instead of workspace packages. Otherwise the packages come from the `workspaces` of the root `package.json` (a list or an object with `packages`), or, when that is absent, from the `packages` list of `pnpm-workspace.yaml`; `workspaces` wins when both files exist. pnpm always adds the root package, but Sisyphus includes it only when a pattern names it, as it does for `workspaces` (for example `.` or `**`), so the root package is not versioned in a pnpm workspace by default. `catalog:` specifiers resolve from the root `catalog`/`catalogs` of `package.json` and the `catalog`/`catalogs` of `pnpm-workspace.yaml`, entry by entry, with `package.json` winning when both define one; the default catalog of pnpm may stand under `catalog` or `catalogs.default`, not under both. `pnpm-workspace.yaml` is read with a strict subset of YAML: comments, blank lines, top-level keys, block or flow lists of strings and block maps of strings nested once for `catalogs`; an anchor, tag, multi-line string, repeated key or tab indentation in `packages`, `catalog` or `catalogs` fails with `_tag` `InvalidWorkspaces` naming the file and line, and other top-level keys are skipped unread. An exclusion needs quotes, as YAML asks for: `'!packages/old'`
- `tag` — npm dist-tag used when publishing
- `commit` — release commit author, email and subject template. Set `author` and a valid `email` together, or both to `""` for Git's own identity. The subject substitutes `{versions}` (`name@version` for up to three packages, public ones and the largest bumps first, then `+N more`), `{packages}` (every package name) and `{message}` (the stone titles joined with `; `, such as `Features; Bug fixes`). The body lists every released package as `- name@version`, then the changes grouped under the `changelog.sections` headings, breaking changes first. Sisyphus recognises its own release commits by the subject template and that package list, so `version --from-commits` never turns them into stones
- `changelog` — `generate` is the default of `roll --changelog`; `sections` maps conventional commit types to headings; `root` adds a combined root changelog; `packageHeader` takes `{emoji}`, `{version}` and `{date}`, and `rootHeader` takes `{date}` and `{packages}`
- `changelog.append` — `false` writes each release entry above the previous ones, newest first; `true` writes it after them, oldest first. The file's title line stays at the top either way. Configs that `init` wrote before 0.14 contain `"append": true`, which had no effect then; set it to `false` to keep newest first
- `commits.skip` / `pr.skip` — what `version --from-commits` and `version --from-pr` leave out. Labels and authors are compared without regard to case, and the patterns are PCRE regular expressions that ignore case
- `commits.breakingBelowOne` — what a derived breaking change does to a package whose current version is below 1.0.0: `"minor"` (the default) lowers its major bump to a minor one, so a 0.x package never reaches 1.0.0 without a deliberate major bump; `"major"` releases 1.0.0. It applies only to bumps derived from commits and pull requests, never to explicit bumps or stones, and Sisyphus warns on stderr for each package it lowers
- `pr.labelMapping` — the bump that a label of a pull request gives; the highest one wins
- `release` — defaults for the corresponding `roll` flags, plus `release.build` (see [Build](#build))
- `release.npmVisibilityTimeout` — seconds to wait after npm publication for each released version to appear on its registry with the integrity of the packed artifact. npm can take minutes, occasionally much longer, to list a new version, so versions still missing after the timeout become report warnings rather than a failed release. `0` skips the check, and a year (31536000) is the most
- `release.replaceWaiting` — lets `roll --pr` carry a merged release that waits for its publication into the next release PR once there is a newer change; off by default, and it needs `release.tags` and `release.push`. See [Replacing a release that waits](commands.md#replacing-a-release-that-waits)
- `dependents` — which manifest sections pull a dependent into a release (`kinds`) and whether dependents are always released or only when their published range no longer admits the new version (`updateInternal`); see [Dependents](#dependents)
- `ignore` — package names or globs that are never released; they are skipped when selecting packages, never pulled in as dependents, and never traversed through. A `*` does not match a `/`, so scoped names need `@scope/*`
- `provider` — the git hosting provider of `origin`; see [Self-hosted providers](#self-hosted-providers)
- `units` — release units that publish one product as several lockstep packages; see [Release units](#release-units)
- `sisyphusDir` — where the pending stones (`stones/`) and the archives of released stones (`released/`) are kept. The config itself always stays at `.sisyphus/config.json`
- `stonesPath` — another directory for the pending stones alone
- `lastStone`, `currentRelease` — managed by the CLI; don't edit them by hand, except to [drop an unpublished release](commands.md#release-pull-request)
- `plugins`, `scripts`, `stones` and `changelog.template`, which older configs contain, have no effect; a warning asks you to remove them

### Globs

`ignore`, the declared build outputs and the workspace patterns (`workspaces` of the root `package.json` or `packages` of `pnpm-workspace.yaml`) take the same globs: `*` and `?` within a segment, `**` across segments, `[ab]`, `{a,b}`, and the extended groups `@(a|b)` (one of them), `!(a|b)` (none of them), `?(a)`, `*(a)` and `+(a)`. One pattern may open at most 1000 groups; a group may list any number of names.

In workspace patterns, a pattern that starts with `!` always leaves packages out, `!(apps)/*` too: write `@(!(apps))/*` for every directory but `apps`. A pattern that finds packages is cut at each `/` first, so a group in it cannot hold one: list `packages/a` and `apps/b` instead of `@(packages/a|apps/b)`.

## Credentials

Sisyphus stores no credentials and takes them from the tools that it runs:

| For | It uses |
| --- | --- |
| GitHub | `gh`, signed in with `gh auth login` or through `GH_TOKEN` or `GITHUB_TOKEN` |
| GitLab | `curl` with `GITLAB_TOKEN`, else `CI_JOB_TOKEN`, else the token of `glab auth login` |
| npm | what `npm publish` uses: a login, a token in `.npmrc` or trusted publishing |
| Pushing | what `git push` uses for the push remote |

A package goes to the registry in its `publishConfig` for its own scope (`publishConfig["<scope>:registry"]`), then to the scope registry in npm's settings, then to `publishConfig.registry`, then to `NPM_CONFIG_REGISTRY` and npm's own default. Scope keys for another scope, or in a package without a scope, are ignored. A registry or push URL with a user name or token in it is refused.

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

The id of a stone that `sis version` or `sis roll --pr` creates starts with a number one more than the highest number among the pending stones and, for `roll --pr`, the stones that the release pull request already carries, or with 1 when there is none. It is padded to at least four digits and followed by eight hexadecimal digits; a pending id that starts with no number, or with one above 1,000,000,000, does not affect it. Stones that `sis stone --merge` joins become one with the id `merged-<milliseconds>`. Stones may also carry a `tag` (prerelease) and the `commits` they were generated from. `roll` merges every pending stone, keeping the highest bump per package. Every pending stone must agree on the prerelease tag, and a package cannot be both a snapshot and a normal release in one roll.

## Dependents

Selecting a package pulls in everything that depends on it, transitively, as a `dependency` bump. Propagation follows only `workspace:` specifiers, which Bun, pnpm and Yarn understand and npm does not — a dependency declared with a plain version range is never treated as an internal edge, even when its name matches a workspace package. Edges come from the manifest sections listed in `dependents.kinds`; the default includes `devDependencies` because bundled packages inline their workspace dependencies at build time. Drop it when only the published manifest matters:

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

A release that publishes to npm builds each public package before packing it, by default with `bun run build` in the package directory. Set `release.build` when you do not use Bun, or when a package has no `build` script:

```json
{
  "release": {
    "build": {
      "command": ["npm", "run", "build"],
      "root": [["npm", "run", "build:types"]],
      "outputs": ["packages/*/dist/**"]
    }
  }
}
```

`root` runs once at the repository root before the first package is packed — for declarations or bundles generated centrally. `command: []` disables the per-package build, which is right for packages that ship their sources. `outputs` declares the gitignored paths the build writes: they are removed before the build and exempted from the guards that otherwise reject untracked and ignored files, while everything else stays rejected. A declared output that Git tracks is refused before any build runs. Commands are executed directly, never through a shell.

## Release units

A release unit ships one product as several npm packages that move in lockstep, the way esbuild does: a launcher package that lists one package per platform as exact-version `optionalDependencies`, and the platform packages, which hold native binaries that only their own platform builds. Declare it under `units`:

```json
{
  "units": {
    "atlas": {
      "root": "atlas",
      "members": [
        "pkg/atlas/npm/atlas-darwin-arm64/package.json",
        "pkg/atlas/npm/atlas-linux-x64/package.json",
        "pkg/atlas/npm/atlas-linux-arm64/package.json",
        "pkg/atlas/npm/atlas/package.json"
      ],
      "versionFiles": [{ "path": "pkg/atlas/package.blood", "pattern": "^\\s*version:\\s*\"([^\"]+)\"" }],
      "prebuilt": {
        "command": ["sh", "-c", "sh scripts/pack.sh atlas --binaries \"$SIS_PREBUILT_DIR\""],
        "tarballs": "pkg/atlas/.build/npm/tarballs",
        "outputs": ["pkg/atlas/.build/**"]
      }
    }
  }
}
```

- The key is the unit's id: lowercase letters and digits, with single inner hyphens. `root` is a repository-relative directory, and every other path of the unit lies under it.
- `members` lists the member manifests, the launcher last. Members need not be workspaces, but none may also be a workspace package or a member of another unit.
- The unit is one package in every plan, named after its launcher: one stone, one changelog at `<root>/CHANGELOG.md`, and every commit that touches a file under `root` belongs to it. Its members stay out of the dependents graph.
- The version lives in every member's `version`, in every exact pin of one member by another, in any dependency section, and in each `versionFiles` entry, whose `pattern` is a PCRE regular expression in multi-line mode (`^` and `$` match at every line) with exactly one capture group, which holds the version, and which matches its file exactly once. `roll` and `roll --pr` refuse a unit that is not in lockstep at its current version (`ReleaseUnitVersionMismatch`), then write the new version into every one of those places and commit them all. Publish-only refuses a unit whose files are not at the version of `currentRelease` (`ReleaseVersionMismatch`).
- A release tags every member (`<member>@<version>`) and publishes the members in the listed order, the launcher last, and makes one provider release, for the launcher. The ledger records each publish, so a publish that fails stops the release before the launcher, and `roll --resume` publishes the rest.
- `prebuilt` replaces the build and `npm pack` for the unit. An npm release removes the unit's `outputs` (by default `<tarballs>/**`), then runs `command` once at the repository root, without a shell, with `SIS_PREBUILT_DIR` set to the absolute path of the directory that the same environment variable names. It refuses when the command changed tracked files, then takes for each public member the one `.tgz` in `tarballs` whose packed `package.json` has the member's name and the release version and pins every other member at that version (`ReleaseUnitTarballMismatch` otherwise), and records the tarballs in the ledger before anything is published. `outputs` count as declared build outputs. Without `SIS_PREBUILT_DIR` naming a directory, an npm release of the unit stops in the preflight (`PrebuiltDirectoryMissing`); so do `--dry-run` and publish-only.
- In this repository, the `Release` workflow builds the binaries a release needs on native runners and passes them in through `SIS_PREBUILT_DIR`; see [`.github/AGENTS.md`](https://github.com/r5n-labs/clis/blob/develop/.github/AGENTS.md#releases).
