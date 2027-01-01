<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/assets/sisyphus.svg" width="128" alt="Sisyphus logo — a boulder on its way uphill">
</p>

# Sisyphus

**Small change records. One release.**

Sisyphus versions and releases the npm packages of a repository, one package or a whole workspace. You record each change as a **stone**, a small JSON file in `.sisyphus/stones/` that is reviewed with the code. A release rolls the pending stones together: it bumps the versions, writes the changelogs and makes one release commit. Tags, pushes, npm publication and releases on GitHub or GitLab follow when you turn them on.

[![npm](https://img.shields.io/npm/v/@r5n/sisyphus.svg)](https://www.npmjs.com/package/@r5n/sisyphus) [![license](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](https://github.com/r5n-labs/clis/blob/develop/LICENSE)

## Install

```sh
npm install -g @r5n/sisyphus
```

The command is `sisyphus`, or `sis` for short. It is one native executable and needs no runtime.

| Platform | Needs |
| --- | --- |
| macOS arm64 (Apple silicon) | macOS 15 or later |
| Linux x64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04) or musl (Alpine 3.22); any x86-64 CPU |
| Linux arm64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04) or musl (Alpine 3.22); an Armv8.2 CPU with the dot product instructions, such as AWS Graviton2 or Raspberry Pi 5 |

There is no binary for Windows or Intel Macs, and Yarn Plug'n'Play is not supported. npm refuses to install the package on Windows; on an Intel Mac `sis` exits 1 and names the supported platforms. On Alpine, and on any Linux without glibc, a static program starts instead, which is slower at heavy work. A glibc older than 2.36 is not supported.

`@r5n/sisyphus` holds a small `sh` launcher, which starts the binary from one of three optional dependencies: `@r5n/sisyphus-darwin-arm64`, `@r5n/sisyphus-linux-x64` or `@r5n/sisyphus-linux-arm64`. If Sisyphus reports that its platform package is not installed, reinstall without `--no-optional` or `--omit=optional`.

Sisyphus runs `git`, and further programs only for what you turn on: `npm` to publish, an authenticated `gh` for GitHub, and `curl` with a [token](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/configuration.md#credentials) for GitLab.

## Quick start

In a Git repository whose root `package.json` has `workspaces`, or whose root `pnpm-workspace.yaml` lists `packages`:

```sh
sis init
sis version
git add .sisyphus
git commit -m "chore: record a change"
sis check
sis roll --dry-run
sis roll
```

- `init` writes `.sisyphus/config.json` and records the current commit as the baseline. For a repository that is one package, run `sis init --single`.
- `version` asks which packages change and how, asks for a message, and writes a stone. Packages that depend on them through `workspace:` specifiers are released too.
- The stone is committed with the change that it describes. `roll` refuses to start while a file that belongs to the release has uncommitted changes.
- `check` shows the pending stones and the versions they give. `roll --dry-run` also runs every check of the release and prints the changelog entries.
- `roll` asks once, then writes the versions and changelogs, deletes the stones and makes the release commit.

Every question has an option, so the same works in a script:

```sh
sis version --minor @acme/core --message "feat: add a parser" --yes
sis roll --yes
```

**Publishing is opt-in.** By default `roll` changes local files and makes the commit, nothing else. Turn on the rest per release (`sis roll --tags --push --npm`) or for every release (`sis init --tags --push --npm --force`).

**Before you publish to npm,** look at `release.build`: an npm release builds each package with `bun run build` unless you set another command, such as `["npm", "run", "build"]`, or `[]` for packages that need no build. See [Build](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/configuration.md#build).

## Commands

| Task | Command |
| --- | --- |
| Set up Sisyphus or change its settings | `sis init` |
| Record a change, with questions | `sis version` |
| Preview stones made from conventional commits | `sis version --from-commits --dry-run` |
| Make a stone from a pull or merge request | `sis version --from-pr --url <url>` |
| Show the packages, the pending stones and the versions they give | `sis check` |
| List, show, edit, merge or delete stones | `sis stone` |
| Check a release and show its changelog entries | `sis roll --dry-run` |
| Release the pending stones | `sis roll` |
| Finish or discard an interrupted release | `sis roll --resume`, `sis roll --abort` |
| Prepare or update the release pull request | `sis roll --pr` |
| Publish the release that a merged release pull request prepared | `sis roll --publish-only` |
| Install the CI workflows | `sis init --ci all` |
| Choose commands from a menu | `sis -i` |

`sis` on its own prints the help and suggests up to three next commands for the state of the current directory; `sis <command> --help` lists the options. The [command reference](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/commands.md) has the details.

## Shell completions

`sis completions bash`, `sis completions zsh` and `sis completions fish` print static completion scripts for both `sis` and `sisyphus` that call no program. Add `eval "$(sis completions bash)"` to `~/.bashrc`, which also works in the bash 3.2 of macOS and needs no bash-completion, or `source <(sis completions zsh)` to `~/.zshrc` below the line that runs `compinit`, or install the fish script with `sis completions fish > ~/.config/fish/completions/sis.fish`, and once more as `sisyphus.fish` if you use that name.

## How it works

- **For scripts.** Every command takes `--json` and then writes one document to stdout. Exit codes are `0` for success, `1` for a failure and `2` for a usage error, such as an unknown option. Without a terminal `roll` needs `--yes`. See [shared behaviour](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/commands.md#behaviour-shared-by-every-command).
- **Interrupted releases.** All read-only checks run before the first file changes. A release that pushes or publishes keeps a ledger below `.git`, so `sis roll --resume` can compare it with the remote and the registry and go on from there. See [`sisyphus roll`](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/commands.md#sisyphus-roll).
- **Release pull request.** `sis init --ci all` writes workflows for GitHub Actions or GitLab CI that turn merged pull requests into stones, keep one release pull request up to date and publish when it is merged. See [GitHub Actions](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/github-actions.md) and [CI workflows](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/commands.md#ci-workflows).
- **Prereleases.** `sis version --tag beta` opens a channel, and a stone without a tag leaves it. See [Prereleases](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/configuration.md#prereleases).
- **Release units.** A launcher and its native platform packages can move in lockstep as one package. See [Release units](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/configuration.md#release-units).

## Documentation

| Guide | Covers |
| --- | --- |
| [Command reference](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/commands.md) | Every command and option, JSON documents, exit codes, the release steps, and migrating from 0.15 |
| [Configuration and release model](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/configuration.md) | Settings, credentials, self-hosted providers, stones, dependents, prereleases, builds and release units |
| [GitHub Actions](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/github-actions.md) | The generated workflows, and a workflow that releases on every push |
| [Changes from the TypeScript Sisyphus](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/changes-from-ts.md) | What differs from 0.17 and earlier, and why |
| [Configuration schema](https://github.com/r5n-labs/clis/blob/develop/pkg/sisyphus/schema.json) | The JSON schema that editors use for `.sisyphus/config.json` |

## Upgrading

Versions up to 0.17 were written in TypeScript and needed Bun. Configs, stones and prepared releases carry over; read [what to know before you upgrade](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/changes-from-ts.md#before-you-upgrade), and coming from 0.15 also [the commands that 0.16 replaced](https://github.com/r5n-labs/clis/blob/develop/docs/sisyphus/commands.md#migrating-from-015).

## Development

See [AGENTS.md](https://github.com/r5n-labs/clis/blob/develop/pkg/sisyphus/AGENTS.md) for the toolchain, tests, layout and packaging.

## Licence

[Apache 2.0](https://github.com/r5n-labs/clis/blob/develop/LICENSE).
