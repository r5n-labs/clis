<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/hydra/assets/logo.svg" width="128" alt="Hydra logo — three serpent heads">
</p>

# Hydra

**One machine. Many runners.**

Run a fleet of self-hosted GitHub Actions runners on your own machine. Hydra downloads each runner version once, shares its binaries across the fleet, registers runners through the GitHub API and manages them as plain background processes.

[![npm version](https://img.shields.io/npm/v/@r5n/hydra.svg)](https://www.npmjs.com/package/@r5n/hydra) [![License](https://img.shields.io/npm/l/@r5n/hydra.svg)](https://github.com/r5n-labs/clis/blob/develop/LICENSE)

Hydra is one native executable, written in Blood, and needs no runtime such as Bun or Node. Coming from 2.x, which was written in TypeScript, read [Changes from 2.x](#changes-from-2x) first: an installed service has to be installed once more.

## Install

```sh
bun add -g @r5n/hydra
npm install -g @r5n/hydra
```

| Platform | Needs |
| --- | --- |
| macOS arm64 (Apple silicon) | macOS 15 or later |
| Linux x64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04); any x86-64 CPU |
| Linux arm64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04); an Armv8.2 CPU with the dot product instructions, such as AWS Graviton2 or Raspberry Pi 5 |

There is no binary for Windows, Intel Macs or musl-based Linux such as Alpine, and Yarn Plug'n'Play is not supported. On a system without a binary, `hydra` exits 1 and names the supported platforms.

The package `@r5n/hydra` holds a small `sh` launcher and installs one of `@r5n/hydra-darwin-arm64`, `@r5n/hydra-linux-x64` or `@r5n/hydra-linux-arm64` as an optional dependency; the launcher replaces itself with that platform's binary. If Hydra reports that its platform package is not installed, reinstall without `--no-optional` or `--omit=optional`.

## Quick start

```sh
hydra init https://github.com/<owner>/<repository>
hydra start --create --wait
hydra status --github
hydra service install
```

`init` asks what the runners are for and saves it as a profile. `start --create` registers the profile's runners and starts them. `service install` keeps them running after a crash and a reboot.

Hydra keeps its configuration and runner state in one home, `~/.hydra` by default, whichever directory you run it from. Set `HYDRA_HOME` or pass `--home <absolute path>` to use another one. `hydra -i` opens the interactive menu. Bare `hydra` prints help, headed by up to three commands it suggests from the files in the home, such as `hydra start --create` for a profile short of runners; `hydra <command> --help` shows that command's options. Help lists the everyday commands first and the rest under "More commands".

Every command except the internal `supervise` takes the global `--json` and then writes one JSON document to stdout, with logs on stderr; a failing check still writes its document before it exits 1. Hydra exits 0 on success, 1 on failure and 2 on a usage error, including a step that needs `--yes` when no terminal can confirm it; it never waits on a prompt in a script. `hydra --help --json` describes every command. See [output, exit codes and scripting](https://github.com/r5n-labs/clis/blob/develop/hydra/docs/reference.md#output-exit-codes-and-scripting).

## Commands

| Task | Command |
| --- | --- |
| Configure a repository or organisation | `hydra init [url]` |
| Register runners up to the profile's count, then start them all | `hydra start [profile] --create [--count <n>]` |
| Start or stop runners, in parallel, waiting until GitHub shows them online | `hydra start [profile] [ids...] [--wait]` / `hydra stop [profile] [ids...]` |
| Inspect runner state, here and on GitHub | `hydra status [--github]` |
| Tail the latest job log | `hydra logs [id]` |
| Update runner binaries and job hooks, a batch at a time | `hydra update [--batch <n>] [--wait]` |
| Deregister and remove runners (all of a profile needs `--yes`) | `hydra remove [profile] [ids...]` / `hydra remove --dry-run` |
| Preview disk cleanup, or delete stale GitHub registrations of removed runners | `hydra cleanup --dry-run` / `hydra cleanup --registrations --yes` |
| List the profiles, show one, make one the default or remove one | `hydra profile [name] [--default \| --remove]` |
| Keep runners alive at login or boot, and see whether the supervisor runs | `hydra service install` / `hydra service` |
| Send alerts to Discord or a fixed command, and test them | `hydra alerts discord \| command` / `hydra alerts --test` |
| Check the home, credentials, alert sinks, DNS and each runner's job hooks (exits 1 on a failed check) | `hydra doctor` |

[Upgrading](https://github.com/r5n-labs/clis/blob/develop/hydra/docs/upgrading.md) takes you from 2.x to this version step by step, and maps each command that 2.1 removed to the one that replaces it.

Runners are background processes with a minimal environment, so secrets in your shell do not reach jobs. Cleanup preserves job workspaces by default, and automatic runner updates are disabled in favour of `hydra update`. Every job first waits for DNS to resolve the GitHub hosts, so a brief resolver outage delays the job instead of failing its checkout. New profiles also remove each job's workspace when it finishes. Runners share one user, so keep them to private repositories you trust.

See the [command and configuration reference](https://github.com/r5n-labs/clis/blob/develop/hydra/docs/reference.md) for flags, profiles, cleanup policy and storage details. Hydra 0.12 and earlier kept state in `.hydra` of the working directory; [upgrading](https://github.com/r5n-labs/clis/blob/develop/hydra/docs/reference.md#upgrading-from-012-or-earlier) shows how to keep using such a fleet.

## Requirements

Every machine needs `bash`, `curl`, `tar` and `ps`: registration and startup use the runner's Bash scripts, and `curl` downloads the runner and sends Discord alerts. How Hydra logs in to GitHub decides the rest:

| Login | Needs on `PATH` |
| --- | --- |
| The [GitHub CLI](https://cli.github.com), which is the default | `gh`, logged in with `gh auth login` |
| A GitHub App, configured as [credentials](https://github.com/r5n-labs/clis/blob/develop/hydra/docs/reference.md#github-credentials) | `openssl`, which signs with the App's key (OpenSSL 3 or later, or the LibreSSL that macOS has), and `curl`; no `gh` |

`hydra doctor` names a program that the App login lacks. Repository runners require repository admin access; organisation runners require the `admin:org` scope, or the App's Self-hosted runners permission. Hydra mints tokens in memory and never puts one on a command line: a runner gets its token in `config.sh`'s environment.

Hydra supports only GitHub runners on macOS and Linux; a `config.json` with another provider or system fails to load. Configuration has an [editor schema](https://github.com/r5n-labs/clis/blob/develop/hydra/schema.json).

## Changes from 2.x

- **Install the service again.** A launchd agent or systemd unit that 2.x installed keeps working after the update, because the package still has the script it starts, but it needs Bun. Run `hydra service install` once: it writes the new definition and starts the supervisor again, and the runners keep running meanwhile. `hydra service` and `hydra doctor` say whether that is still to be done. Do it before you remove Bun. For a LaunchDaemon that you installed yourself, install what `hydra service install --dry-run --daemon` prints.
- Hydra is a native binary for the [platforms above](#install). On Intel Macs and Alpine only 2.x, which needs Bun, is left (`@r5n/hydra@2`), and it gets no further releases. Windows never worked.
- Commands, options, JSON documents and exit codes stay as they were, and so do the home, its `config.json`, records and alert queue. A 2.x Hydra and this one can use the same home.
- Text output is plain: no boxes or spinners, and no colours but those of a failure. A failure begins with `error:`, its advice with `hint:`. At a terminal the help breaks its lines between words, `error:` is red and the hint dimmed; a pipe, `--json`, `NO_COLOR` and `TERM=dumb` get no colours. Scripts that read text should use `--json`.
- A GitHub App needs `openssl` on `PATH`.
- On Linux arm64 Hydra installs GitHub's arm64 runner; 2.x installed the x64 one.
- To go back to 2.x, run `hydra service uninstall` first: 2.x has no program at the path that the new definition names.

[docs/changes-from-ts.md](https://github.com/r5n-labs/clis/blob/develop/hydra/docs/changes-from-ts.md) lists every difference with its reason.

## Development

See [AGENTS.md](https://github.com/r5n-labs/clis/blob/develop/hydra/AGENTS.md) for the toolchain, tests, layout and packaging.

## Licence

[Apache 2.0](https://github.com/r5n-labs/clis/blob/develop/LICENSE).
