<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/packages/hydra/assets/logo.svg" width="128" alt="Hydra logo — three serpent heads">
</p>

# Hydra

**One machine. Many runners.**

Create and manage local self-hosted GitHub Actions runners for a repository or organisation. Hydra downloads each runner version once, shares its binaries across the fleet and registers runners through the GitHub API, signed in with your `gh` login or a GitHub App.

[![npm version](https://img.shields.io/npm/v/@r5n/hydra.svg)](https://www.npmjs.com/package/@r5n/hydra) [![License](https://img.shields.io/npm/l/@r5n/hydra.svg)](./LICENSE)

Hydra keeps its profiles and runner state in one home, `~/.hydra` by default, whichever directory you run it from. Set `HYDRA_HOME` or pass `--home <absolute path>` to use another one.

## Quick start

```sh
bun add -g @r5n/hydra
hydra init https://github.com/owner/repo -c 2
hydra create
hydra start
hydra status
```

`hydra -i` opens the interactive menu. Bare `hydra` prints help; `hydra <command> --help` shows that command's options.

## Everyday commands

| Task | Command |
| --- | --- |
| Configure a repository or organisation | `hydra init [url]` |
| Create runners up to the target count | `hydra create [profile] [count]` |
| Start or stop runners | `hydra start [profile] [ids...]` / `hydra stop [profile] [ids...]` |
| Inspect runner state, here and on GitHub | `hydra status [--github]` |
| Delete stale GitHub registrations of removed runners | `hydra reconcile --dry-run` / `hydra reconcile --yes` |
| Tail the latest job log | `hydra logs [id]` |
| Check the home, credentials, host toolchain, DNS and each runner's job hooks | `hydra doctor` |
| Show slot drivers and check this host for them | `hydra driver list` / `hydra driver check [driver]` |
| Print v2 pools for this home's profiles | `hydra migrate --dry-run` |
| Add, change or remove a pool and its scale set | `hydra pool add <pool>` / `hydra pool set <pool>` / `hydra pool remove <pool>` |
| Build the pinned Linux runner image for container drivers | `hydra image build linux [--docker]` |
| Record the pools' runner groups and fork pull request policy, or compare them with the record | `hydra guard record` / `hydra guard check` |
| Build and promote a Tart golden for macOS VM slots | `hydra image build macos --base <image@sha256:digest>` / `hydra image promote <golden>` |
| Run the pools: a fresh guest for each job, destroyed after it | `hydra serve` |
| List, or remove, the runner images and slot logs Hydra no longer needs | `hydra prune [--yes]` |
| Send alerts to Discord or a fixed command, and test them | `hydra alerts set discord \| command` / `hydra alerts test [--burst <n>]` |
| Run the host daemon that admits guests, or ask it for leases and offers | `hydra host serve` / `hydra host status` |
| Print or check the host budget | `hydra host-budget print` / `hydra host-budget check` |
| Print the pf anchor for container guests, or verify the loaded one | `hydra net print` / `hydra net verify` |
| Print the pinned host toolchain and its root install script, or verify the installed one | `hydra toolchain print [--script]` / `hydra toolchain verify` |
| Print the LaunchDaemons for the host daemon and this fleet | `hydra service print [--host] [--script]` |
| Preview disk cleanup | `hydra cleanup --dry-run` |
| Update runner binaries and job hooks | `hydra update` |
| Deregister and remove runners | `hydra remove [profile] [ids...]` |
| Manage fleet profiles | `hydra profile` |
| Retire a 0.x fleet without cutting off a job | `hydra legacy inventory \| drain \| stop \| deregister \| wipe` |

Runners are background processes; start them again after a reboot. Cleanup preserves job workspaces by default, and automatic runner updates are disabled in favour of `hydra update`. Every job first waits for DNS to resolve the GitHub hosts, so a brief resolver outage delays the job instead of failing its checkout. New profiles also remove each job's workspace when it finishes; runners still share one user, so keep them to private repositories you trust.

See the [command and configuration reference](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md) for flags, profiles, cleanup policy and storage details. Hydra 0.12 and earlier kept state in `.hydra` of the working directory; [upgrading](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md#upgrading-from-012-or-earlier) shows how to keep using such a fleet.

## Requirements

- Bun, `bash`, `curl` and `tar`.
- An authenticated `gh` (`gh auth login`), or a GitHub App configured as [credentials](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md#github-credentials). Repository runners require repository admin access; organisation runners require the `admin:org` scope, or the App's Self-hosted runners permission. Hydra mints registration and removal tokens in memory and hands them to the runner's `config.sh` in its environment, never on its command line.
- macOS on Apple Silicon or Linux on x64. Windows is not supported: registration and startup use the runner's Bash scripts.

## Licence

[Apache 2.0](LICENSE).
