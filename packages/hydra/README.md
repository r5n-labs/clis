<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/packages/hydra/assets/logo.svg" width="128" alt="Hydra logo — three serpent heads">
</p>

# Hydra

**One machine. Many runners.**

Run a fleet of self-hosted GitHub Actions runners on your own machine. Hydra downloads each runner version once, shares its binaries across the fleet, registers runners through the GitHub API and manages them as plain background processes.

[![npm version](https://img.shields.io/npm/v/@r5n/hydra.svg)](https://www.npmjs.com/package/@r5n/hydra) [![License](https://img.shields.io/npm/l/@r5n/hydra.svg)](./LICENSE)

```sh
bun add -g @r5n/hydra
```

Hydra keeps its configuration and runner state in one home, `~/.hydra` by default, whichever directory you run it from. Set `HYDRA_HOME` or pass `--home <absolute path>` to use another one. `hydra -i` opens the interactive menu. Bare `hydra` prints help, headed by up to three commands it suggests from the files in the home, such as `hydra start --create` for a profile short of runners; `hydra <command> --help` shows that command's options. Help lists the everyday commands first and the rest under "More commands".

Every command except the internal `supervise` takes the global `--json` and then writes one JSON document to stdout, with logs on stderr; a failing check still writes its document before it exits 1. Hydra exits 0 on success, 1 on failure and 2 on a usage error, including a step that needs `--yes` when no terminal can confirm it; it never waits on a prompt in a script. `hydra --help --json` describes every command. See [output, exit codes and scripting](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md#output-exit-codes-and-scripting).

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

Coming from Hydra 2.0? [Upgrading](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/upgrading.md) maps each removed command to the one that replaces it.

Runners are background processes with a minimal environment, so secrets in your shell do not reach jobs. Cleanup preserves job workspaces by default, and automatic runner updates are disabled in favour of `hydra update`. Every job first waits for DNS to resolve the GitHub hosts, so a brief resolver outage delays the job instead of failing its checkout. New profiles also remove each job's workspace when it finishes. Runners share one user, so keep them to private repositories you trust.

See the [command and configuration reference](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md) for flags, profiles, cleanup policy and storage details. Hydra 0.12 and earlier kept state in `.hydra` of the working directory; [upgrading](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md#upgrading-from-012-or-earlier) shows how to keep using such a fleet.

## Requirements

- Bun.
- An authenticated `gh` (`gh auth login`), or a GitHub App configured as [credentials](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md#github-credentials). Repository runners require repository admin access; organisation runners require the `admin:org` scope, or the App's Self-hosted runners permission. Hydra mints tokens in memory and never puts one on a command line: a runner gets its token in `config.sh`'s environment.
- `bash`, `curl` and `tar`, on macOS on Apple Silicon or Linux on x64. Hydra supports only GitHub runners on macOS and Linux: registration and startup use the runner's Bash scripts, and `config.json` with another provider or system fails to load.

## Licence

[Apache 2.0](LICENSE).
