# How pools work

[Hydra](../README.md) / How pools work

A pool serves the jobs that ask for its labels, each in a fresh guest that Hydra creates for that job and destroys afterwards. No runner waits idle: a pool with no jobs has no guests, and a guest exists only while its job needs it. This page explains the model: the [slot drivers](#drivers) that create guests, the [demand sources](#demand) that tell a pool how many it needs, the [host daemon](#admission) that decides what starts, and what keeps jobs apart ([isolation](#isolation)). The [reference](reference.md) has every command, setting and limit.

Hydra follows the model of GitHub's [Actions Runner Controller](https://github.com/actions/actions-runner-controller): runner scale sets bring the demand, every runner is a just-in-time runner registered for one job, and each pool scales from zero to its ceiling. Hydra needs no Kubernetes cluster and, like ARC's listener, no public endpoint: it runs on the host itself, starts a VM rather than a pod for each job, and asks the host whether the guest fits before it starts one.

## A job's path

1. A workflow job asks for labels with `runs-on`, and GitHub queues it.
2. The pool's [demand source](#demand) learns of it: GitHub assigns it to the pool's runner scale set, or Hydra finds it queued in the pool's repository or one its runner group admits.
3. [`hydra serve`](reference.md#serve) records a new slot in the [slot ledger](reference.md#the-slot-ledger) and asks the [host daemon](#admission) for a lease of the pool's class, priority and resources. Until the lease is granted nothing exists on the host, and the job waits at GitHub.
4. With the lease, the pool's [driver](#drivers) creates and starts a guest from a digest-pinned image or a promoted golden.
5. Hydra mints a just-in-time runner named after the slot, registered for one job, and hands its configuration to the guest on standard input.
6. The runner takes one job, runs it and exits.
7. Hydra copies the runner's log, unless the pool is secret-bearing, destroys the guest, verifies that the guest, its storage and its network are gone, deletes the runner's registration if GitHub still lists it, and returns the lease.

Every step is recorded in the ledger before Hydra acts on it, and a minted runner right after the mint, so after a restart of `hydra serve`, of the host daemon or of the host, Hydra picks each slot up where it was: it adopts the guests that still run their jobs and cleans up after those that died. Guests keep running while `hydra serve` restarts. A step that fails, or takes longer than its watchdog, sends the slot to be destroyed. A guest that cannot be destroyed or verified gone keeps its lease, so it still counts against the host, and raises an alert until a later attempt verifies it gone. The [slot life cycle](reference.md#slot-life-cycle) lists every phase and its watchdog.

## Drivers

A slot driver creates one guest for one job and destroys it afterwards. Each pool names its driver, or `auto`, which takes the first driver for the host that meets the pool's needs (Docker, other architectures, a desktop session, secrets). Hydra checks the driver against the pool whenever it reads `config.json`, and `hydra serve` reads each driver's health every minute. A driver with an error takes no new guests until it recovers, while running guests keep their jobs; Hydra never moves a pool to another driver on its own. `hydra driver list` shows what `auto` picks on a host, and `hydra driver check` names each finding with its fix.

### What each driver guarantees

This version includes two drivers, both for macOS hosts on Apple silicon:

| | `apple-container` | `tart` |
| --- | --- | --- |
| Guests | Linux | macOS, and Linux where a pool needs what Apple container lacks |
| Kernel | its own Linux VM per guest, through Apple container | its own VM per guest, cloned from a promoted golden |
| Image | the [Linux runner image](reference.md#linux-runner-image), pinned by its digest | a promoted [Tart golden](reference.md#tart-goldens), whose disk and configuration Hydra hashes again before its first clone and daily after, hourly for a secret-bearing one |
| Network | a network of its own from the fleet's pool; the host daemon's [pf anchor](reference.md#pf-anchor) drops traffic from guest ranges to the host's addresses and to private, shared, link-local, multicast and reserved ranges, and all IPv6 on the guest bridges | softnet, a setuid root helper on the host, blocks the same IPv4 ranges and every IPv4 address of the host; the golden turns IPv6 off in the guest |
| Host files | none: no volume, mount, published port or socket, or SSH agent; Hydra reads each guest's configuration back after create and deletes a guest that has any | none: no directory share or extra disk |
| Host services | none reachable over the network while the anchor holds; Apple container's own services run on the host as the fleet's account | none reachable through softnet's block list |
| Inside the guest | the runner runs as an unprivileged user without capabilities or `sudo`; in a Docker pool it may use Docker Engine, which runs with the fixed capability list Docker needs | the runner runs as the golden's runner user: the image's administrator on macOS, `runner` on Linux |
| Limit per host | one guest per free network in the fleet's pool | two macOS guests, across every fleet |
| Gone when | `container list --all` no longer shows it, and its network goes back to the pool once nothing is attached | its directory has left the Tart store and its `tart run` process has ended |

No command either driver runs carries a host share, nested virtualisation or the runner configuration, and Tart guests are never suspended; [Apple container](reference.md#apple-container) and [Tart](reference.md#tart) in the reference list the exact commands.

`hydra driver list` also describes three drivers that this version does not include, so that pools can be checked against them:

| Driver | Host | Boundary | Pools with secrets |
| --- | --- | --- | --- |
| `firecracker` | Linux with a usable `/dev/kvm` and cgroup v2 | a microVM per guest | yes |
| `podman-gvisor` | Linux, for hosts without KVM | a user-space kernel, not a VM: an escape lands on the host | only with `allowWeakerIsolation` |
| `native` | macOS on Apple silicon | a dedicated host user, sharing the host's kernel | never |

`hydra serve` lists a pool on one of these drivers as unavailable and takes no jobs for it.

### Matching a driver to a pool

| The pool's jobs need | Pool setting | Drivers that can serve it |
| --- | --- | --- |
| a Linux guest | `guestOs: linux` | `apple-container`, `tart` |
| a macOS guest | `guestOs: macos` | `tart` |
| Docker | `docker: full` | `apple-container`, `tart` |
| amd64 binaries on an arm64 host | `foreignArch: true` | `apple-container` and `tart` through Rosetta |
| a desktop session | `guiSession: true` | `tart` |
| secrets | `secretBearing: true` | `apple-container`, `tart` |

Pin the driver in a production pool, so a host change cannot swap it; keep `auto` for a first run. A pool of macOS VMs runs at most two jobs at once, the macOS VMs a host may run, and Hydra refuses a higher ceiling.

## Demand

A demand source tells a pool how many slots it wants. Each pool has one, set by its `demand`:

| | `scaleset` | `poll` |
| --- | --- | --- |
| Who matches jobs to the pool | GitHub, by the scale set's labels and its runner group's policy | Hydra: a queued job whose labels the pool's labels all include, in a repository the pool's runner group admits |
| Demand signal | the assigned job count in the statistics of each message on a long-poll session | the queued jobs of the queued and in-progress workflow runs, read every 20 seconds |
| Slots wanted | the assigned job count, capped by the advertised capacity | the pool's busy slots plus its queued jobs, capped by its ceiling |
| Capacity | advertised on every poll: the pool's live slots plus the host's current [offer](#offers), never above its ceiling; jobs beyond it stay queued at GitHub | the pool's ceiling; leases decide what starts |
| GitHub API cost | one long poll at a time per pool | the run and job listings of each admitted repository every round, mostly answered `304 Not Modified`, which GitHub does not count against its primary rate limit |
| Use for | pools that scale from zero, such as Linux pools | pools whose fixed slots share capacity by priority, such as macOS VMs, and as a fallback while the scale set service fails |

A scale set that advertises no capacity is assigned no jobs, so its demand is invisible while its slots are full. That is why pools that share the host's two macOS VMs poll: Hydra still sees every queued job while both VMs are busy, counts each job for the pool with the highest `priority` that can take it, and a priority pool such as a release pool takes the next free VM. Nothing running is pre-empted.

Both sources follow the same rules:

- **Idempotent.** A pool requests only the slots beyond those the ledger already holds between `requested` and `busy`, so news handled twice never starts a second guest. A scale set message is acknowledged only after it has been handled.
- **One job per runner.** Each slot gets one just-in-time runner named after it. A crash between minting a runner and recording it is recovered on the next start: a runner of the slot's name in the same scale set, or with the pool's labels, that runs no job is removed and minted again.
- **Unknown means none.** A source that is connecting, waiting out another session, or failing wants no new slots, and the pool neither starts nor retires slots until it knows the demand again.
- **Operator decisions stay with the operator.** Only [`hydra pool`](reference.md#pool) creates or deletes a scale set, and Hydra never changes a scale set's labels: to change them, remove the pool and add it again. Switching a pool between `scaleset` and `poll` is `hydra pool set <pool> --demand`, never automatic.

When demand falls, a pool first withdraws slots still waiting for a lease, then retires online runners without a job, removing the registration before it destroys the guest, so a runner that has just taken a job keeps it. [Demand sources](reference.md#demand-sources) in the reference has the timings and error handling of each source.

## Admission

One root service per host, [`hydra host serve`](reference.md#host), decides which guests may start. Every fleet asks it for a lease before it creates a guest and returns the lease once the guest is verified gone. No lease, no guest: a job that does not fit waits in GitHub's queue rather than on the host. The daemon serves each fleet on its own socket, owned by the fleet's account, so the socket a request arrives on is the fleet's identity.

### What a lease needs

The [host budget file](reference.md#host-budget-file), owned by root, sets the memory guests may commit, the vCPU per core, the disk thresholds, the macOS VM cap and, for each fleet, its account, weight, highest priority, guest network range and a ceiling per class. Every pool leases one class: `macos-vm` for macOS guests in VMs, `native` for the `native` driver and `linux` for every other guest. A lease is granted when:

- the fleet holds fewer guests of the class than its ceiling, and a macOS VM keeps the host within its cap;
- the committed memory and vCPU plus the request fit the budget;
- the host's memory pressure is normal, its free and inactive memory covers the request with a reserve to spare, and its load average is below the budget's factor per core;
- the free disk space allows the class: no macOS VM below `lowGiB`, no guest at all below `criticalGiB`, and the guest's disk leaves at least `criticalGiB` free;
- for a Linux guest on macOS, the pf anchor holds.

The memory and vCPU are the pool's `resources`, committed in full for the guest's whole life, because a guest VM may keep memory its job has freed until it ends. As committed-memory arithmetic only: in a budget of 40 GiB, a 12 GiB and an 8 GiB macOS VM leave 20 GiB, room for five 4 GiB Linux guests; the live checks may admit fewer.

### Who goes first

Waiting requests are served by priority, highest first: a pool's `priority`, capped by its fleet's `maxPriority`. At the same priority the fleet with the fewest leases at that priority per unit of `weight` goes first, and each fleet's requests go in arrival order. A request that waits for memory, vCPU, the host's live state or disk space holds back every request behind it, so a large or high-priority guest is not starved by a stream of small ones. Nothing is pre-empted: a running job always finishes.

### Offers

A scale set pool takes jobs only as fast as the host can start guests for them. The daemon turns its headroom into offers: for each pool with recent jobs, the number of further leases of the pool's shape it could grant at once, split between pools and fleets by the same priorities and weights as real requests. A pool advertises its live slots plus its offer, so jobs beyond the host's headroom stay in GitHub's queue, where they wait up to 24 hours. A pool with no recent jobs is still offered one slot when one would fit, because a scale set that advertises nothing sees no new job; an offer unused for 60 seconds goes back to the others. Offers reserve nothing, so the daemon stays the only judge of what starts.

### When the daemon is away

While a fleet cannot reach the daemon, its slots wait for their leases, every offer is 0, running guests keep their jobs, and after 2 minutes the fleet raises an alert. The daemon writes its lease file before it answers, so a restart never forgets a lease; once back, it reloads the file, each fleet reports the slots it holds, and it adopts any it had no lease for, so a crash can make it too careful but never too generous.

## Isolation

Each boundary, and what holds it:

| Between | What keeps them apart |
| --- | --- |
| one job and the next | a fresh guest per job, destroyed and verified gone; a runner registered for one job only; a job-started check that fails the job when the guest has started a job before, its workspace is not empty or the runner configuration is still on it, and in guests from the Linux runner image when the home differs from the image's |
| a job and the host | the guest's own kernel in a VM; no host file, socket or port shared into the guest; a host-side network filter; a hard time limit on every tool call |
| a job and the networks around it | the [pf anchor](reference.md#pf-anchor) or softnet: guests reach public addresses only, not the host, the local network, other guests or link-local addresses such as cloud metadata |
| a job and its runner's credentials | the just-in-time configuration travels on standard input, lives in a `0600` file on the guest's RAM disk only until the runner starts and deletes it, and never appears on a command line, in a log, in the ledger or in an error; the ledger refuses any value shaped like a secret |
| pools with secrets and pools without | `secretBearing` pools run only on drivers with a VM boundary, or on `podman-gvisor` with `allowWeakerIsolation`, and never on `native`. They give no runner logs, on `tart` start from a secret-bearing golden that only an approved promotion changes, with RAM disks for the runner's home and temporary files, and fail a job that leaves key files outside them; the guard refuses a runner group that admits public repositories to them |
| repositories and pools | GitHub's runner group policy decides which repositories' jobs reach a pool; [`hydra guard`](reference.md#guard) records that policy, the fork pull request settings and the runners in each group, and drains a pool when any of them changes or a runner appears that Hydra did not mint |
| fleets on one host | an account, a socket, ceilings, a weight and a guest network range per fleet; a fleet sees and releases only its own leases |

What the model does not cover:

- **The internet.** Guests reach public addresses, so a job can send out anything it can read, its own secrets included. Decide what reaches a pool with runner groups, environments and the fork pull request policy.
- **Root inside the guest.** The boundaries Hydra relies on are the VM and the host-side filter, not the guest's own settings. A Docker pool's runner controls Docker Engine, and macOS guests run the runner as the image's administrator, so a job may change its guest's DNS servers or network settings. The VM and the host-side IPv4 filter still hold, but a Tart guest keeps IPv6 off only through its golden's settings, which such a job can undo.
- **A VM escape.** A job that escapes its VM lands in the process that runs the VM on the host, Apple container's services or `tart run`, as the fleet's account. Use each fleet's account for that fleet only, and keep the account's home free of anything a job must not reach.
- **The repositories you admit.** Pools without secrets still run code from every repository their runner group admits. GitHub advises that self-hosted runners [should almost never be used for public repositories](https://docs.github.com/en/actions/reference/security/secure-use).
- **0.x profiles.** Runners created from profiles are persistent processes sharing one host user, with none of these boundaries; see their [residual risk](reference.md#residual-risk) and [migrating from profiles](migrating.md).

## Example: one Mac host

An organisation `acme` runs Linux checks, Linux builds with Docker, general macOS jobs and a release pipeline with signing secrets on one Mac:

```sh
hydra pool add linux --fleet acme --url https://github.com/acme --runner-group ci \
  --labels self-hosted,Linux,ARM64,acme-linux --guest-os linux --driver apple-container \
  --demand scaleset --ceiling none --cpus 2 --memory-mib 4096 --disk-gib 30
hydra pool add linux-docker --url https://github.com/acme --runner-group ci \
  --labels self-hosted,Linux,ARM64,acme-linux-docker --guest-os linux --driver apple-container \
  --docker full --foreign-arch --demand scaleset --ceiling none --cpus 4 --memory-mib 8192 --disk-gib 80
hydra pool add macos --url https://github.com/acme --runner-group ci \
  --labels self-hosted,macOS,ARM64,acme-macos --guest-os macos --driver tart \
  --demand poll --ceiling 2 --cpus 4 --memory-mib 8192 --disk-gib 60
hydra pool add release --url https://github.com/acme --runner-group release \
  --labels self-hosted,macOS,ARM64,acme-release --guest-os macos --driver tart --secret-bearing \
  --demand poll --ceiling 2 --priority 90 --max-job-minutes 180 --cpus 6 --memory-mib 12288 --disk-gib 80
```

- The Linux pools scale from zero with no ceiling of their own; the fleet's free networks, the host budget and the daemon's live checks decide how many run at once.
- The two macOS pools share the host's two VMs. When both wait, `release` takes the next free VM, and a job whose labels both pools match counts for one of them only, `release` while it has room.
- `release` has a runner group of its own, open to selected repositories only. The guard drains the pool when the group's repositories change, and refuses it when the group allows public repositories.
- `fleet.networks` in `config.json`, for example `{ "range": "10.64.0.0/19", "subnetPrefix": 24 }`, gives the Apple container guests 32 networks, so at most 32 Linux guests run at once.
- The host budget gives fleet `acme` the `linux` and `macos-vm` classes, for example `"ceilings": { "linux": "none", "macos-vm": 2 }`, and a `guestRange` that holds the range in `fleet.networks`, so the pf anchor covers every Linux guest.
