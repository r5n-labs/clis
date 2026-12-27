<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/sisyphus/assets/logo.svg" width="128" alt="Sisyphus logo — a boulder on its way uphill">
</p>

# Sisyphus

**Small change records. One release.**

Record pending package changes as **stones**: reviewable JSON files in `.sisyphus/stones/`. Roll them together to bump versions, write changelogs and create a release commit. Enable tags, pushes, npm publication and provider releases when you need them.

[![npm](https://img.shields.io/npm/v/@r5n/sisyphus.svg)](https://www.npmjs.com/package/@r5n/sisyphus) [![license](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](https://github.com/r5n-labs/clis/blob/develop/LICENSE)

Sisyphus is one native executable, written in Blood, and needs no runtime such as Bun or Node. The command is `sisyphus`, or `sis` for short. Packages are discovered from your root `package.json` workspaces. Coming from 0.17 or earlier, which were written in TypeScript, read [Changes from 0.17](#changes-from-017) first.

## Install

```sh
bun add -g @r5n/sisyphus
npm install -g @r5n/sisyphus
```

| Platform | Needs |
| --- | --- |
| macOS arm64 (Apple silicon) | macOS 15 or later |
| Linux x64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04); any x86-64 CPU |
| Linux arm64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04); an Armv8.2 CPU with the dot product instructions, such as AWS Graviton2 or Raspberry Pi 5 |

There is no binary for Windows, Intel Macs or musl-based Linux such as Alpine, and Yarn Plug'n'Play is not supported. On a system without a binary, `sis` exits 1 and names the supported platforms.

The package `@r5n/sisyphus` holds a small `sh` launcher and installs one of `@r5n/sisyphus-darwin-arm64`, `@r5n/sisyphus-linux-x64` or `@r5n/sisyphus-linux-arm64` as an optional dependency; the launcher replaces itself with that platform's binary. If Sisyphus reports that its platform package is not installed, reinstall without `--no-optional` or `--omit=optional`.

## Quick start

```sh
sis init
sis version
sis check
sis roll
```

`init` creates the configuration. `version` prompts for package bumps and a message, then saves a stone. `check` previews the release. `roll` applies the pending stones and creates a release commit. Not sure what comes next? Run `sis` on its own: help suggests up to three commands for the state of the current directory.

**Publishing is opt-in.** By default, `roll` updates local files and creates the commit. Review the [release options](https://github.com/r5n-labs/clis/blob/develop/sisyphus/docs/commands.md#sisyphus-roll) before enabling external operations.

## Everyday commands

| Task | Command |
| --- | --- |
| Create a stone interactively | `sis version` |
| Preview stones from conventional commits | `sis version --from-commits --dry-run` |
| Inspect pending changes | `sis check` |
| List, edit, merge or delete stones | `sis stone` |
| Preview a release and its changelog entries | `sis roll --dry-run` |
| Resume an interrupted release | `sis roll --resume` |
| Create a stone from a pull request | `sis version --from-pr --url <url>` |
| Prepare the release pull request | `sis roll --pr` |
| Install CI workflows | `sis init --ci all` |

Use `sis -i` for the interactive menu and `sis <command> --help` for options. Every command takes `--json` for one machine-readable document on stdout, and exits `0` on success, `1` on failure and `2` on a usage error such as an unknown option. Without a terminal, `roll` needs `--yes` to release. See [shared behaviour](https://github.com/r5n-labs/clis/blob/develop/sisyphus/docs/commands.md#behaviour-shared-by-every-command) for details, and [Migrating from 0.15](https://github.com/r5n-labs/clis/blob/develop/sisyphus/docs/commands.md#migrating-from-015) for the commands that 0.16 replaced. Sisyphus follows workspace dependencies, supports prerelease channels and keeps a durable ledger so interrupted external operations can be reconciled before resuming.

## Guides

| Guide | Covers |
| --- | --- |
| [Command reference](https://github.com/r5n-labs/clis/blob/develop/sisyphus/docs/commands.md) | Versioning, releases, stones, pull requests, CI workflows and migrating from 0.15 |
| [Configuration and release model](https://github.com/r5n-labs/clis/blob/develop/sisyphus/docs/configuration.md) | Config fields, stone format, dependency propagation, prereleases, builds and [Release units](https://github.com/r5n-labs/clis/blob/develop/sisyphus/docs/configuration.md#release-units) of native platform packages |
| [GitHub Actions](https://github.com/r5n-labs/clis/blob/develop/sisyphus/docs/github-actions.md) | Push-based releases, trusted publishing and generated workflows |

Configuration has an [editor schema](https://github.com/r5n-labs/clis/blob/develop/sisyphus/schema.json).

## Changes from 0.17

- Sisyphus is a native binary for the [platforms above](#install). On Windows, Intel Macs and Alpine only 0.17, which needs Bun, is left (`@r5n/sisyphus@0.17`), and it gets no further releases.
- Commands, options, JSON documents and exit codes stay as they were, and so do the config, the stones, the release PR and the generated workflows. A release prepared by 0.17 still publishes, and one that 0.17 left unfinished still resumes.
- A new project's `.sisyphus/config.json` holds only the settings that differ from the defaults.
- Questions are drawn on stderr, so they need a terminal there as well as on stdin and stdout. Other text output has no colour, except that a terminal shows `error:` in red and dims the hint of a failure. At a terminal the help breaks its lines between words.
- GitLab operations need `curl`.
- `--npm=false` and the like are refused with exit code 2: use `--no-npm`.
- `commits.skip.messagePatterns` and the version patterns of release units are PCRE instead of JavaScript regular expressions; the common syntax is the same.

[docs/changes-from-ts.md](https://github.com/r5n-labs/clis/blob/develop/sisyphus/docs/changes-from-ts.md) lists every difference with its reason.

## Requirements

- Git, and `npm` to publish. A root `workspaces` field unless using `single` mode.
- Bun for the default build command, `bun run build`; [`release.build`](https://github.com/r5n-labs/clis/blob/develop/sisyphus/docs/configuration.md) sets another one.
- Authenticated `gh` for GitHub pull requests and releases. GitLab operations use `curl` with `GITLAB_TOKEN` or `glab`. GitHub Enterprise, self-managed GitLab and SSH host aliases need the [`provider` setting](https://github.com/r5n-labs/clis/blob/develop/sisyphus/docs/configuration.md#self-hosted-providers).

## Development

See [AGENTS.md](https://github.com/r5n-labs/clis/blob/develop/sisyphus/AGENTS.md) for the toolchain, tests, layout and packaging.

## Licence

[Apache 2.0](https://github.com/r5n-labs/clis/blob/develop/LICENSE).
