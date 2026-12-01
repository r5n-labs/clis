<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/packages/hydra/assets/logo.svg" width="128" alt="Hydra logo — three serpent heads">
</p>

# Hydra

**One machine. Many runners.**

Run self-hosted GitHub Actions runners on your own machine, each job in a fresh guest that Hydra creates for it and destroys afterwards. Pools take their demand from GitHub's runner scale sets, as Actions Runner Controller does, mint a just-in-time runner for every job and keep no guest waiting idle. A host daemon admits each guest against the host's memory, CPU and disk, and leaves the jobs that do not fit in GitHub's queue.

Hydra's 0.x profiles, persistent runners that share one host user, are deprecated. They still work beside pools under `hydra legacy`, and [migrating from profiles](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/migrating.md) moves a fleet over without cutting off a job.

[![npm version](https://img.shields.io/npm/v/@r5n/hydra.svg)](https://www.npmjs.com/package/@r5n/hydra) [![License](https://img.shields.io/npm/l/@r5n/hydra.svg)](./LICENSE)

```sh
bun add -g @r5n/hydra
```

Hydra keeps its configuration, ledger and runner state in one home, `~/.hydra` by default, whichever directory you run it from. Set `HYDRA_HOME` or pass `--home <absolute path>` to use another one. `hydra -i` opens the interactive menu. Bare `hydra` prints help; `hydra <command> --help` shows that command's options.

Commands that report something, among them `doctor`, `driver list` and `check`, `guard check`, `image list`, `prune`, `host status`, `host-budget check`, `net verify`, `toolchain verify` and every `legacy` command, take the global `--json` and then write one JSON document to stdout, with logs on stderr; a failing check still writes its document before it exits 1. Hydra exits 0 on success, 1 on failure and 2 on a usage error, including a step that needs `--yes` when no terminal can confirm it; it never waits on a prompt in a script. `hydra --help --json` describes every command. See [output, exit codes and scripting](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md#output-exit-codes-and-scripting).

## Pools

A pool is a label set and a runner group that Hydra serves with one guest per job:

- **Drivers** create the guests: `apple-container` runs each Linux job in its own Apple container VM, and `tart` each macOS job in its own Tart VM, at most two per host. Neither shares host files with a guest, and both keep guests off the host and its networks with a host-side filter.
- **Demand** comes from a runner scale set, so GitHub assigns jobs and a pool scales from zero to its ceiling, or from polling queued jobs, for pools whose fixed slots share capacity by priority, such as macOS VMs.
- **Admission** is the host daemon's: every guest needs a lease, granted from a root-owned budget and the host's live state, in priority order with a fair share between fleets.
- **Isolation** keeps jobs apart from each other and from the host: the runner's configuration travels on standard input only, every guest is verified gone after its job, and a guard drains a pool when its runner group or organisation policy changes.

[How pools work](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/pools.md) explains each part, what each driver guarantees and what the model does not cover. [Migrating from profiles](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/migrating.md) walks through setting up a host, step by step; on a host without a 0.x fleet, skip its first and last steps.

| Task | Command |
| --- | --- |
| Show slot drivers and check this host for them | `hydra driver list` / `hydra driver check [driver]` |
| Print pools for this home's profiles | `hydra migrate --dry-run` |
| Add, change or remove a pool and its scale set | `hydra pool add <pool>` / `hydra pool set <pool>` / `hydra pool remove <pool>` |
| Build the pinned Linux runner image for container drivers | `hydra image build linux [--docker]` |
| Build and promote a Tart golden for macOS VM slots | `hydra image build macos --base <image@sha256:digest>` / `hydra image promote <golden>` |
| Record the pools' runner groups and fork pull request policy, or compare them with the record | `hydra guard record` / `hydra guard check` |
| Run the pools: a fresh guest for each job, destroyed after it | `hydra serve` |
| List, or remove, the runner images and slot logs Hydra no longer needs | `hydra prune [--yes]` |
| Send alerts to Discord or a fixed command, and test them | `hydra alerts set discord \| command` / `hydra alerts test [--burst <n>]` |
| Run the host daemon that admits guests, or ask it for leases and offers | `hydra host serve` / `hydra host status` |
| Print or check the host budget | `hydra host-budget print` / `hydra host-budget check` |
| Print the pf anchor for container guests, or verify the loaded one | `hydra net print` / `hydra net verify` |
| Print the pinned host toolchain and its root install script, or verify the installed one | `hydra toolchain print [--script]` / `hydra toolchain verify` |
| Print the LaunchDaemons for the host daemon and this fleet | `hydra service print [--host] [--script]` |
| Check the home, credentials, alert sinks, host toolchain, DNS and each runner's job hooks (exits 1 on a failed check) | `hydra doctor` |

## Profiles (deprecated)

Profiles are Hydra's 0.x model: persistent runners for a repository or organisation that share one host user. Hydra downloads each runner version once, shares its binaries across the fleet and registers runners through the GitHub API.

Hydra 1.0 keeps the profile commands under `hydra legacy`, and each warns that profiles are deprecated when it runs: `hydra start` is now `hydra legacy start`, and so on. `hydra stop` is now `hydra legacy halt`, because `hydra legacy stop` is the retirement step that stops only drained runners once they are idle. The old names exit with code 1 and name the new ones.

| Task | Command |
| --- | --- |
| Configure a repository or organisation | `hydra legacy init [url]` |
| Create runners up to the target count | `hydra legacy create [profile] [count]` |
| Start or stop runners | `hydra legacy start [profile] [ids...]` / `hydra legacy halt [profile] [ids...]` |
| Inspect runner state, here and on GitHub | `hydra legacy status [--github]` |
| Delete stale GitHub registrations of removed runners | `hydra legacy reconcile --dry-run` / `hydra legacy reconcile --yes` |
| Tail the latest job log | `hydra legacy logs [id]` |
| Preview disk cleanup | `hydra legacy cleanup --dry-run` |
| Update runner binaries and job hooks | `hydra legacy update` |
| Deregister and remove runners (all of a profile needs `--yes`) | `hydra legacy remove [profile] [ids...]` / `hydra legacy remove --dry-run` |
| Manage fleet profiles | `hydra legacy profile` |
| Retire a 0.x fleet without cutting off a job | `hydra legacy inventory \| drain \| stop \| deregister \| wipe` |

Runners are background processes with a minimal environment, so secrets in your shell do not reach jobs; start them again after a reboot. Cleanup preserves job workspaces by default, and automatic runner updates are disabled in favour of `hydra legacy update`. Every job first waits for DNS to resolve the GitHub hosts, so a brief resolver outage delays the job instead of failing its checkout. New profiles also remove each job's workspace when it finishes; runners still share one user, so keep them to private repositories you trust.

See the [command and configuration reference](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md) for flags, profiles, pools, cleanup policy and storage details. Hydra 0.12 and earlier kept state in `.hydra` of the working directory; [upgrading](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md#upgrading-from-012-or-earlier) shows how to keep using such a fleet.

## Requirements

- Bun.
- An authenticated `gh` (`gh auth login`), or a GitHub App configured as [credentials](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md#github-credentials). Repository runners require repository admin access; organisation runners and scale sets require the `admin:org` scope, or the App's Self-hosted runners permission. Hydra mints tokens in memory and never puts one on a command line: a profile's runner gets its token in `config.sh`'s environment, and a pool's guest gets its just-in-time configuration on standard input.
- Pools: a macOS host on Apple silicon, macOS 26 or later for Linux guests and macOS 13 or later for macOS guests; root once, to install the [host toolchain](https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/reference.md#host-toolchain), the host budget and the services.
- Profiles: `bash`, `curl` and `tar`, on macOS on Apple Silicon or Linux on x64. Windows is not supported: registration and startup use the runner's Bash scripts.

## Licence

[Apache 2.0](LICENSE).
