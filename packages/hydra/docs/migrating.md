# Migrating from profiles to pools

[Hydra](../README.md) / Migrating from profiles to pools

Profiles keep persistent runners that share one host user, so every job can read what the jobs before it left behind. [Pools](pools.md) run each job in a fresh guest that Hydra destroys afterwards. This guide moves a fleet from one to the other without cutting off a job: the pools take jobs first, and only then do the [retirement steps](reference.md#retiring-a-0x-fleet) of `hydra legacy` retire the old runners.

Both models can share a home: the profile commands ignore pools, and `hydra serve` ignores profiles. Hydra 1.0 keeps the profile commands under [`hydra legacy`](reference.md#legacy): `hydra start` is now `hydra legacy start`, `hydra stop` is now `hydra legacy halt`, and so on. Each step below says which account runs it. Steps marked root need it once: Hydra prints a script for you to review and run with `sudo sh`, and never runs one itself. On a host without a 0.x fleet, skip steps 1 and 8 and write the pools with [`hydra pool add`](reference.md#pool).

## Before you start

- **A macOS host on Apple silicon.** This version includes the [`apple-container`](reference.md#apple-container) driver for Linux guests, on macOS 26 or later, and the [`tart`](reference.md#tart) driver for macOS guests, on macOS 13 or later. `hydra driver list` shows what this host can run.
- **An account for the fleet.** Run the pools as a standard account used for nothing else, whose `~/.hydra` becomes the fleet's home. The host daemon refuses root, and one account per fleet keeps each fleet's guests, sockets and leases apart.
- **GitHub access for scale sets.** A GitHub App with the Self-hosted runners organisation permission (read and write), or a `gh` login with the `admin:org` scope, as [GitHub credentials](reference.md#github-credentials) describes. `poll` pools also read workflow runs and jobs, which needs the App's Actions repository permission (read) or the `repo` scope, and [`hydra guard`](reference.md#guard) reads the runner groups and the fork pull request policy.
- **A sink for alerts.** Pools refuse to run without one.

## 1. See what your profiles become

As the account that owns the 0.x home:

```sh
hydra migrate --dry-run
```

It prints one pool per GitHub profile, as a `pools` object for `config.json`, and writes nothing; GitLab and Windows profiles are skipped with the reason. Keep the printed `pools` object for step 3, and review each pool before you use it:

- **`secretBearing`.** Every migrated pool holds secrets, because 0.x runners shared one user and any job could read another's. Set it to `false` only for pools whose jobs hold no secrets: secret-bearing pools give no runner logs, and their Tart guests need a secret-bearing golden that changes only by an approved promotion.
- **`demand`.** Linux pools get `scaleset`, so they scale from zero; macOS pools get `poll`, so pools that share the host's two macOS VMs can take turns by `priority`.
- **`ceiling` and `resources`.** The ceiling is the profile's runner count, at most 2 for macOS guests. The resources are starting values; size them to the jobs, because the host daemon commits them in full for every guest.
- **`labels` and `runnerGroup`.** The labels are the ones the profile's runners registered with, so existing workflows reach the pool unchanged. An organisation pool keeps its profile's runner group, which decides the repositories whose jobs reach it.

## 2. Install the host toolchain (root)

Hydra, Bun, Apple container, Tart and softnet run from pinned, checksummed artefacts in paths only root can write, so no job or operator account can change what the host daemon or a fleet executes. As an unprivileged account, read this version's npm integrity, download the artefacts that [`hydra toolchain print`](reference.md#toolchain) lists and check each digest. Then print the install script, review it and run it as root:

```sh
integrity="$(npm view @r5n/hydra@<version> dist.integrity)"
hydra toolchain print --integrity "$integrity" --script --stage /path/to/downloads --group <fleet group> > install.sh
sudo sh install.sh
hydra toolchain verify
```

`--group` is the fleet account's own group, the only one that may run softnet for Tart guests.

From here on, run Hydra as the fleet's account through `/opt/hydra/bin/hydra`.

## 3. Set the fleet and its pools

As the fleet's account, write the reviewed pools into its `config.json` with a `fleet`, and give Linux guests their networks:

```json
"fleet": { "id": "acme", "networks": { "range": "10.64.0.0/19", "subnetPrefix": 24 } }
```

Each running Linux guest takes a network of its own, so these 32 networks run at most 32 Linux guests at once.

Then let each `scaleset` pool find or create its scale set, which `hydra serve` needs:

```sh
hydra pool set linux --demand scaleset
```

For a new pool, [`hydra pool add`](reference.md#pool) writes the pool and finds or creates its scale set at once, from flags; `fleet.networks` is still set by hand. Either way Hydra adopts a scale set of the same name with the same labels and refuses one with other labels, because it never changes a scale set's labels.

## 4. Write the host budget and start the host daemon (root)

The [host budget](reference.md#host-budget-file), `/etc/hydra/host.json` owned by root, gives each fleet its account, weight, highest priority, ceilings per class and guest network range. Keep `fleet.networks` inside the fleet's `guestRange`, so the [pf anchor](reference.md#pf-anchor) covers its guests. Check the budget against the fleet's pools as the fleet's account:

```sh
hydra host-budget check
```

Print the host daemon's LaunchDaemon into a staging directory, review it, then install and load it as root:

```sh
hydra service print --host > /path/to/stage/org.r5nlabs.hydra.host.plist
hydra service print --host --script --stage /path/to/stage > install-host.sh
sudo sh install-host.sh
hydra host status
hydra net verify
```

## 5. Build the guests' images

```sh
hydra image build linux
hydra image build linux --docker
hydra image build macos --base <image@sha256:digest>
hydra image promote <golden>
```

Build the Docker variant only for pools with `docker`. A secret-bearing macOS pool needs `hydra image build macos --secret-bearing`, promoted with `--approve <sha256>` after you have looked at it; see [image](reference.md#image).

## 6. Set an alert sink and record the guard

```sh
hydra alerts set discord --webhook-file /path/to/webhook
hydra alerts test
hydra guard record
```

`hydra guard record` stores each pool's runner group, repository access, workflow restrictions and fork pull request policy, and accepts the runners already in each group, the 0.x runners among them, so they are not reported as foreign while they drain. Check the host and the whole set-up:

```sh
hydra driver check
hydra doctor
```

## 7. Serve the pools

Run `hydra serve` in a terminal first and watch a job of each pool run: its runner is named `hydra-<fleet>-<pool>-<id>`. Then stop it and install it as a LaunchDaemon, so it starts at boot and restarts after a crash:

```sh
hydra service print > /path/to/stage/org.r5nlabs.hydra.fleet.acme.plist
hydra service print --script --stage /path/to/stage > install-fleet.sh
sudo sh install-fleet.sh
```

Until step 8 the 0.x runners keep taking jobs too, so a job may run on either.

## 8. Retire the 0.x runners

As the account that owns the 0.x home, one step at a time:

```sh
hydra legacy inventory
hydra legacy drain --yes
hydra legacy stop --wait --yes
hydra legacy deregister --yes
hydra legacy wipe --yes
```

`drain` moves the old runners into a runner group that no repository may use, so GitHub sends every new job to the pools, and a job already running finishes. Each later step acts only on runners it can prove belong to that home, once the step before it has finished. Runners of a repository profile belong to no group and cannot be drained: stop them with `hydra legacy halt` once they are idle. Once the old home records no runners, `hydra legacy profile remove` removes its profiles.

## Going back

Until `hydra legacy drain`, the 0.x runners keep taking jobs beside the pools. Stopping `hydra serve` leaves running guests to finish their jobs, and its pools take no new jobs while it is stopped. `hydra pool remove <pool>` deletes a pool's scale set once none of its slots remain.
