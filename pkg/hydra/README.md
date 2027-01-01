<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/assets/hydra.svg" width="128" alt="Hydra logo — three serpent heads">
</p>

# Hydra

**One machine. Many runners.**

Hydra runs a fleet of self-hosted GitHub Actions runners on your own machine. It downloads each runner version once, shares its binaries across the fleet, registers the runners through the GitHub API and manages them as plain background processes. It is for people who want their CI on a Mac or a Linux host of their own, without a container platform.

[![npm version](https://img.shields.io/npm/v/@r5n/hydra.svg)](https://www.npmjs.com/package/@r5n/hydra) [![License](https://img.shields.io/npm/l/@r5n/hydra.svg)](https://github.com/r5n-labs/clis/blob/develop/LICENSE)

## Install

```sh
npm install -g @r5n/hydra
```

Hydra is one native executable and needs no runtime.

| Platform | Needs |
| --- | --- |
| macOS arm64 (Apple silicon) | macOS 15 or later |
| Linux x64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04) or musl (Alpine 3.22); any x86-64 CPU |
| Linux arm64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04) or musl (Alpine 3.22); an Armv8.2 CPU with the dot product instructions, such as AWS Graviton2 or Raspberry Pi 5 |

There is no binary for Windows or Intel Macs, and Yarn Plug'n'Play is not supported. On Alpine, and on any Linux without glibc, a static program starts instead, which is slower at heavy work. A glibc older than 2.36 is not supported. The reference describes [what the package installs](https://github.com/r5n-labs/clis/blob/develop/docs/hydra/reference.md#the-npm-package).

Every machine also needs `bash`, `curl`, `tar` and `ps`, and what the login to GitHub takes:

| Login | Needs on `PATH` | Access to a repository | Access to an organisation |
| --- | --- | --- | --- |
| The [GitHub CLI](https://cli.github.com), the default | `gh`, logged in with `gh auth login` | admin | the `admin:org` scope |
| A [GitHub App](https://github.com/r5n-labs/clis/blob/develop/docs/hydra/reference.md#github-credentials) | `openssl` 3 or later, or the LibreSSL that macOS has; no `gh` | Administration (read and write) | Self-hosted runners (read and write) |

## Quick start

Use the URL of a private repository that you administer, or of an organisation:

```sh
hydra init https://github.com/your-name/your-repository --runners 2
hydra start --create --wait
hydra status --github
hydra service install
```

`init` writes a profile called `main`; without a URL it asks for the values at a terminal. `start --create` downloads the runner, registers `runner-1` and `runner-2`, starts them and waits until GitHub shows them online. `service install` keeps them running after a crash and a reboot.

A workflow uses them with `runs-on: self-hosted`. `hydra doctor` checks the setup at any time, and bare `hydra` suggests the likely next command.

## Commands

| Task | Command |
| --- | --- |
| Set up a runner profile for a repository or organisation | `hydra init [url]` |
| Register runners up to the profile's count, then start them all | `hydra start [profile] --create [--count <n>]` |
| Start or stop runners | `hydra start [profile] [ids...] [--wait]`, `hydra stop [profile] [ids...]` |
| Show the runners here, or compare them with GitHub | `hydra status [--github]` |
| Show the latest job log of a runner | `hydra logs [id]` |
| Update runner binaries and job hooks, a batch at a time | `hydra update [--batch <n>] [--wait]` |
| Stop, deregister and delete runners | `hydra remove [profile] [ids...] [--dry-run]` |
| Free disk space, or delete stale registrations on GitHub | `hydra cleanup [--dry-run]`, `hydra cleanup --registrations` |
| List the profiles, show one, make one the default or remove one | `hydra profile [name] [--default \| --remove]` |
| Keep runners alive, and see whether the supervisor runs | `hydra service install`, `hydra service` |
| Send alerts to Discord or a command, and test them | `hydra alerts discord`, `hydra alerts command`, `hydra alerts --test` |
| Check the home, credentials, alert sinks, DNS and job hooks | `hydra doctor` |

`hydra <command> --help` lists the options of one command, and `hydra -i` opens a menu. The [reference](https://github.com/r5n-labs/clis/blob/develop/docs/hydra/reference.md#commands) explains each command.

## Shell completions

`hydra completions bash`, `hydra completions zsh` and `hydra completions fish` print static completion scripts that call no program. Add `eval "$(hydra completions bash)"` to `~/.bashrc`, which also works in the bash 3.2 of macOS and needs no bash-completion, or `source <(hydra completions zsh)` to `~/.zshrc` below the line that runs `compinit`, or install the fish script with `hydra completions fish > ~/.config/fish/completions/hydra.fish`.

## How it behaves

- **One home.** Configuration and runner state live in `~/.hydra`, whichever directory you run Hydra from. Set `HYDRA_HOME` or pass `--home <absolute path>` to use [another home](https://github.com/r5n-labs/clis/blob/develop/docs/hydra/reference.md#hydra-home).
- **A small environment.** Runners do not get your shell's environment, so secrets in it do not reach jobs. Hydra keeps GitHub tokens in memory and never puts one on a command line.
- **Updates when you say so.** The runner's own updater is off; `hydra update` replaces the binaries of idle runners and leaves a runner with a job alone.
- **Hooks around each job.** A job first [waits for DNS](https://github.com/r5n-labs/clis/blob/develop/docs/hydra/reference.md#dns-wait), so a short outage delays it instead of failing its checkout. Profiles that `hydra init` writes also [remove the workspace](https://github.com/r5n-labs/clis/blob/develop/docs/hydra/reference.md#workspace-cleanup) when a job finishes. `hydra cleanup` leaves job workspaces alone unless you pass `--work`.
- **A supervisor.** The [service](https://github.com/r5n-labs/clis/blob/develop/docs/hydra/reference.md#service) starts runners that went down, compares them with GitHub, and sends [alerts](https://github.com/r5n-labs/clis/blob/develop/docs/hydra/reference.md#alert-sinks) when one needs a person.

### Security

All runners of a machine share one user, with no VM or container between jobs. Keep them to private repositories that you trust, and do not run workflows of forks on them. The reference names the [residual risk](https://github.com/r5n-labs/clis/blob/develop/docs/hydra/reference.md#residual-risk).

### Scripts and agents

With `--json` every command but the internal `supervise` writes exactly one JSON document to stdout and its progress to stderr. Exit code 0 is success, 1 a failure and 2 a usage error. Hydra never waits on a prompt without a terminal: a step that needs a confirmation exits 2 and names `--yes`. `hydra --help --json` describes the whole CLI. See [output, exit codes and scripting](https://github.com/r5n-labs/clis/blob/develop/docs/hydra/reference.md#output-exit-codes-and-scripting).

## Documentation

- [Reference](https://github.com/r5n-labs/clis/blob/develop/docs/hydra/reference.md): every command, the home, `config.json`, GitHub credentials, alerts, job hooks and how Hydra works
- [Upgrading](https://github.com/r5n-labs/clis/blob/develop/docs/hydra/upgrading.md): the steps from 2.x, and the commands that 2.1 replaced
- [Changes from the TypeScript Hydra](https://github.com/r5n-labs/clis/blob/develop/docs/hydra/changes-from-ts.md): every difference since 2.1, with its reason
- [Editor schema](https://github.com/r5n-labs/clis/blob/develop/pkg/hydra/schema.json) for `config.json`

## Upgrading

Hydra 2 was written in TypeScript and needed Bun. A service that it installed keeps running after the update, but still needs Bun: run `hydra service install` once before you remove Bun, and read [upgrading](https://github.com/r5n-labs/clis/blob/develop/docs/hydra/upgrading.md) for the other steps.

## Development

Hydra is written in Blood. See [AGENTS.md](https://github.com/r5n-labs/clis/blob/develop/pkg/hydra/AGENTS.md) for the toolchain, the tests, the layout and the packaging.

## Licence

[Apache 2.0](https://github.com/r5n-labs/clis/blob/develop/LICENSE).
