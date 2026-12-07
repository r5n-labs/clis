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

Hydra keeps its configuration and runner state in one home, `~/.hydra` by default, whichever directory you run it from. Set `HYDRA_HOME` or pass `--home <absolute path>` to use another one. `hydra -i` opens the interactive menu. Bare `hydra` prints help; `hydra <command> --help` shows that command's options.

Every command except `alerts` takes the global `--json` and then writes one JSON document to stdout, with logs on stderr; a failing check still writes its document before it exits 1. Hydra exits 0 on success, 1 on failure and 2 on a usage error, including a step that needs `--yes` when no terminal can confirm it; it never waits on a prompt in a script. `hydra --help --json` describes every command. See [output, exit codes and scripting](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md#output-exit-codes-and-scripting).

## Commands

| Task | Command |
| --- | --- |
| Configure a repository or organisation | `hydra init [url]` |
| Create runners up to the target count | `hydra create [profile] [count]` |
| Start or stop runners, in parallel, waiting until GitHub shows them online | `hydra start [profile] [ids...] [--wait]` / `hydra stop [profile] [ids...]` |
| Keep runners alive, restart fallen ones, clean up stale registrations | `hydra supervise` |
| Start the supervisor at login or boot | `hydra service install` / `hydra service status` |
| Inspect runner state, here and on GitHub | `hydra status [--github]` |
| Delete stale GitHub registrations of removed runners | `hydra reconcile --dry-run` / `hydra reconcile --yes` |
| Tail the latest job log | `hydra logs [id]` |
| Preview disk cleanup | `hydra cleanup --dry-run` |
| Update runner binaries and job hooks, a batch at a time | `hydra update [--batch <n>] [--wait]` |
| Deregister and remove runners (all of a profile needs `--yes`) | `hydra remove [profile] [ids...]` / `hydra remove --dry-run` |
| Manage profiles | `hydra profile list \| default \| remove` |
| Send alerts to Discord or a fixed command, and test them | `hydra alerts set discord \| command` / `hydra alerts test [--burst <n>]` |
| Check the home, credentials, alert sinks, DNS and each runner's job hooks (exits 1 on a failed check) | `hydra doctor` |

Runners are background processes with a minimal environment, so secrets in your shell do not reach jobs. Cleanup preserves job workspaces by default, and automatic runner updates are disabled in favour of `hydra update`. Every job first waits for DNS to resolve the GitHub hosts, so a brief resolver outage delays the job instead of failing its checkout. New profiles also remove each job's workspace when it finishes. Runners share one user, so keep them to private repositories you trust.

See the [command and configuration reference](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md) for flags, profiles, cleanup policy and storage details. Hydra 0.12 and earlier kept state in `.hydra` of the working directory; [upgrading](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md#upgrading-from-012-or-earlier) shows how to keep using such a fleet.

## Requirements

- Bun.
- An authenticated `gh` (`gh auth login`), or a GitHub App configured as [credentials](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md#github-credentials). Repository runners require repository admin access; organisation runners require the `admin:org` scope, or the App's Self-hosted runners permission. Hydra mints tokens in memory and never puts one on a command line: a runner gets its token in `config.sh`'s environment.
- `bash`, `curl` and `tar`, on macOS on Apple Silicon or Linux on x64. Windows is not supported: registration and startup use the runner's Bash scripts.

## Licence

[Apache 2.0](LICENSE).
