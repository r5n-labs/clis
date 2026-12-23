<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/packages/sisyphus/assets/logo.svg" width="128" alt="Sisyphus logo — a boulder on its way uphill">
</p>

# Sisyphus

**Small change records. One release.**

Record pending package changes as **stones**: reviewable JSON files in `.sisyphus/stones/`. Roll them together to bump versions, write changelogs and create a release commit. Enable tags, pushes, npm publication and provider releases when you need them.

[![npm](https://img.shields.io/npm/v/@r5n/sisyphus.svg)](https://www.npmjs.com/package/@r5n/sisyphus) [![license](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./LICENSE)

Runs on [Bun](https://bun.sh). The command is `sisyphus`, or `sis` for short. Packages are discovered from your root `package.json` workspaces.

## Quick start

```sh
bun add -g @r5n/sisyphus
sis init
sis version
sis check
sis roll
```

`init` creates the configuration. `version` prompts for package bumps and a message, then saves a stone. `check` previews the release. `roll` applies the pending stones and creates a release commit. Not sure what comes next? Run `sis` on its own: help suggests up to three commands for the state of the current directory.

**Publishing is opt-in.** By default, `roll` updates local files and creates the commit. Review the [release options](https://github.com/r5n-labs/clis/blob/develop/packages/sisyphus/docs/commands.md#sisyphus-roll) before enabling external operations.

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

Use `sis -i` for the interactive menu and `sis <command> --help` for options. Every command takes `--json` for one machine-readable document on stdout, and exits `0` on success, `1` on failure and `2` on a usage error such as an unknown option. Without a terminal, `roll` needs `--yes` to release. See [shared behaviour](https://github.com/r5n-labs/clis/blob/develop/packages/sisyphus/docs/commands.md#behaviour-shared-by-every-command) for details, and [Migrating from 0.15](https://github.com/r5n-labs/clis/blob/develop/packages/sisyphus/docs/commands.md#migrating-from-015) for the commands that 0.16 replaced. Sisyphus follows workspace dependencies, supports prerelease channels and keeps a durable ledger so interrupted external operations can be reconciled before resuming.

## Guides

| Guide | Covers |
| --- | --- |
| [Command reference](https://github.com/r5n-labs/clis/blob/develop/packages/sisyphus/docs/commands.md) | Versioning, releases, stones, pull requests, CI workflows and migrating from 0.15 |
| [Configuration and release model](https://github.com/r5n-labs/clis/blob/develop/packages/sisyphus/docs/configuration.md) | Config fields, stone format, dependency propagation, prereleases, builds and [Release units](https://github.com/r5n-labs/clis/blob/develop/packages/sisyphus/docs/configuration.md#release-units) of native platform packages |
| [GitHub Actions](https://github.com/r5n-labs/clis/blob/develop/packages/sisyphus/docs/github-actions.md) | Push-based releases, trusted publishing and generated workflows |

Configuration has an [editor schema](https://github.com/r5n-labs/clis/blob/develop/packages/sisyphus/schema.json).

## Requirements

- Bun and Git; a root `workspaces` field unless using `single` mode.
- Authenticated `gh` for GitHub pull requests and releases. GitLab operations use `GITLAB_TOKEN` or `glab`. GitHub Enterprise, self-managed GitLab and SSH host aliases need the [`provider` setting](https://github.com/r5n-labs/clis/blob/develop/packages/sisyphus/docs/configuration.md#self-hosted-providers).

## Licence

[Apache 2.0](LICENSE).
