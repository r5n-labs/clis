# Command and configuration reference

[Hydra](../README.md) / Command and configuration reference

[How pools work](pools.md) explains the model behind pools: drivers, demand sources, admission and isolation. [Migrating from profiles](migrating.md) sets a host up step by step.

## Commands

### Output, exit codes and scripting

Commands that report something accept the global `-j, --json`, before or after the command name: `doctor`, `driver list`, `driver check`, `guard check`, `migrate`, `image list`, `prune`, `host status`, `host-budget print`, `host-budget check`, `net verify`, `toolchain verify` and every `legacy` command. With it, stdout carries exactly one JSON document, the command's result or, on failure, `{"error": {"_tag", "message", "hint", "exitCode", "causes"}}`; progress, warnings and summaries go to stderr. A check that finds a problem still writes its result and then exits with code 1, as it does without `--json`: `driver check`, `guard check`, `host-budget check` and `toolchain verify` with `ok` false, `net verify` with `state` other than `ok` or `enforced` false, and `prune --yes` with the items it could not remove in `removed.failed`. `--json` on any other command is a usage error. `hydra --help --json` describes every command, `hydra <command> --help --json` one command, and `hydra --version --json` prints the version.

| Exit code | Meaning |
| --- | --- |
| 0 | success |
| 1 | failure: the command, or at least one runner in a batch, did not finish what it was asked to do |
| 2 | usage error: an unknown command or option, a malformed or misplaced value, a missing or surplus argument, `--json` on a command without JSON output, a relative `--home` or `HYDRA_HOME`, or a step that needs confirmation without `--yes` while there is no terminal or `--json` is set |

Options are parsed strictly: an unknown option such as `--dry-rum` stops the command before it changes anything, and a boolean flag never consumes the next word. Hydra never waits on a prompt without a terminal: a step that needs confirmation exits 2 and names the flag to pass instead. The `legacy` batch commands (`start`, `halt`, `update`) carry on past a runner that fails, report each failure with its tag in the JSON `failed` list and exit 1 at the end.

### doctor

`hydra doctor` checks the home, the credentials, the alert sinks and the host toolchain, and what the [job hooks](#job-hooks) of a 0.x fleet depend on, without changing anything. It first prints the [Hydra home](#hydra-home) in use and every other home it finds, with their profile and runner counts: a `.hydra` directory holding a `config.json` in the working directory, in one of its parent directories or at the default `~/.hydra`. Unless the config cannot be read, it then names the [GitHub credentials](#github-credentials) in use and, when `HYDRA_GITHUB_API_URL` is set, the API root Hydra sends its tokens to or why it refuses that root; for a GitHub App it checks the key file's owner and mode without reading the key. When the [host toolchain](#host-toolchain) is installed, it walks it as `hydra toolchain verify` does and exits with code 1 on any problem, after the alert sink check. When its `config.json` cannot be read, it reports that and stops there. A home with pools and no profiles passes once its sinks and toolchain do, and a home with neither exits with code 1 and points at [`hydra pool add`](#pool). For a home with profiles it then prints the DNS servers the host uses (`scutil --dns`, or `/etc/resolv.conf` on Linux), then for each profile times a lookup of every DNS-wait host with the same command the hook uses, and lists each runner's hooks as `configured`, `missing` or `outdated` (run `hydra legacy update`), `off`, or `set to another script`. A running runner whose `.env` changed after it started is marked `restart`, because the runner has not loaded the change yet. Each distinct host is looked up once, concurrently, however many profiles list it, and a lookup that hits its timeout says so.

For a home with profiles, `doctor` exits 1 when any check fails: missing or outdated job hooks, a private key file with the wrong owner or mode, or one that cannot be read, an API root Hydra refuses, or a host that does not resolve while DNS wait is on. Warnings, such as other homes, a host that does not resolve while DNS wait is off, hooks set to another script, a runner to restart, or a record with no runner in its directory, leave the exit code at 0. With `--json`, the report carries `home`, `ok`, `profiles` and a `checks` list of `{id, status, detail}` entries, one for each failure (`fail`) or warning (`warn`).

When `config.json` names [alert sinks](#alert-sinks), or has pools, `doctor` lists the sinks after the credentials. It checks each Discord secret file's owner and mode without reading it, names the API root from `HYDRA_DISCORD_API_URL` when it is set, or why it refuses that root, and reports a sink that Discord stopped and alerts that have waited over an hour for a sink. With pools and no sink it stops there and exits with code 1, because nothing would hear about a pool's trouble.

### driver

`hydra driver list` and `hydra driver check [driver]` describe the [slot drivers](#slot-drivers), which run each job in a guest created for it, and whether this host can run them. Neither reads `config.json`, so both work with a damaged one.

- `hydra driver list` prints the host as Hydra sees it (`uname -s` and `uname -m`, the version from `sw_vers -productVersion` on macOS or `uname -r` on Linux, and on Linux whether `/dev/kvm` is readable and writable and whether cgroup v2 is mounted), then each driver with what it guarantees, whether this host meets its operating system, architecture and version needs, and whether this version of Hydra includes it. The last line names the driver `auto` picks on this host for Linux and for macOS guests.
- `hydra driver check [driver]` checks one driver, or every driver for this host's operating system, and prints each finding as an `error` or a `warning` with a code and a fix. The host's platform is checked first; a driver's own checks run only on a host that meets its platform needs, and count as an error when they do not finish within a minute. The command exits with code 1 when any checked driver has an error, including a driver that this version of Hydra does not include.

With `--json`, `driver list` writes `{"host", "drivers", "auto"}`: `host` holds the facts above (`os`, `osName`, `version`, `arch`, `kvm`, `cgroupV2`); each entry of `drivers` holds `id`, its `capabilities`, whether this version `included` it, whether it `fitsHost` and, when it does not, the `blocker` finding; and `auto` maps `linux` and `macos` to the driver `auto` picks, or `null`. `driver check --json` writes `{"host", "drivers", "ok"}`, each entry `{"driver", "status", "findings"}` with `status` `available` or `unavailable` and each finding as `{"code", "level", "detail", "fix"}`. An unknown driver, or a host without drivers, gives the error document instead.

### pool

`hydra pool add`, `set` and `remove` change the [pools](#pools) in `config.json`. They are the only commands that create or delete a pool's runner scale set; [demand sources](#demand-sources) only read it.

`hydra pool add <pool>` checks the settings as `config.json` would, then writes the pool. A `scaleset` pool first gets its scale set: Hydra looks up the pool's runner group (`Default` for a repository pool), then finds or creates the scale set named `<fleet>-<pool>-<host>` in it with the pool's labels and runner updates turned off, and records its id in `ledger/scalesets.json` in the [home](#hydra-home), a `0600` file in a `0700` directory. A scale set of that name with the same labels is adopted; one with other labels is refused, because Hydra never changes a scale set's labels, and nothing is written. A `poll` pool calls no GitHub API.

- `--url <url>`, `--runner-group <name>`, `--labels <a,b,…>`, `--guest-os <linux|macos>`, `--driver <driver|auto>` (default `auto`), `--demand <scaleset|poll>`, `--ceiling <n|none>` the pool's settings, as under [pools](#pools)
- `--cpus <n>`, `--memory-mib <n>`, `--disk-gib <n>` the resources of each guest
- `--docker <none|limited|full>`, `--foreign-arch`, `--gui-session`, `--secret-bearing`, `--allow-weaker-isolation`, `--max-job-minutes <n>`, `--priority <n>` the optional settings
- `--fleet <id>` set the fleet id when `config.json` has none
- `--host <id>` this host's id in the scale set's name, lowercase letters and digits, at most 16 characters (default: the first part of the host name, reduced to those)

`hydra pool set <pool>` changes the pool's demand source or ceiling and checks the result. Switching to `scaleset` finds or creates the scale set as `add` does, unless one is already recorded. Switching to `poll`, the operator's fallback when the scale set service fails, keeps the scale set registered.

- `--demand <scaleset|poll>` the new demand source
- `--ceiling <n|none>` the new ceiling
- `--host <id>` this host's id, for a scale set created now

`hydra pool remove <pool>` deletes the pool's recorded scale set, its record and the pool's settings. It refuses while the [slot ledger](#the-slot-ledger) holds a slot of the pool that has not ended, including one whose guest is still being destroyed. Before it deletes, it reads the scale set by its recorded id and refuses when that id now names another scale set or another runner group. A scale set that is already gone is reported and its record removed.

### guard

`hydra guard record` and `hydra guard check` watch the GitHub settings that decide which jobs reach the [pools](#pools), so that a change made on GitHub cannot quietly send other jobs to them. Both read GitHub with GET requests only and change nothing there.

`hydra guard record` reads, for each pool:

- an organisation pool's runner group, found by name: its id, which repositories it admits (`all`, `private` or `selected`, and for `selected` the repositories by id), whether it allows public repositories, and whether it is restricted to selected workflows and which;
- a repository pool's repository: whether it is private, internal or public;
- the fork pull request policy: for an organisation, its settings for fork pull requests of private repositories (whether their workflows run, need approval, get write tokens, get secrets and variables) and which outside contributors need approval in public repositories; for a repository, the setting that applies to its visibility;
- the runners in the runner group, or registered to the repository, that Hydra did not mint, which it accepts as they are, for example a 0.x fleet that [`hydra legacy`](#legacy) has not retired yet.

It writes them to `ledger/guard.json` in the [home](#hydra-home), a `0600` file in a `0700` directory, replacing the earlier record, and prints what it recorded, the runners it accepted and what changed since the last record. It refuses, and writes nothing, when a pool's runner group does not exist, or when a secret-bearing pool's runner group allows public repositories or its repository is public.

`hydra guard check` reads the same settings and compares them with the record. It prints each pool with `✓`, or with `✗` and every finding:

- a setting that differs from the record, including a repository that may now use the runner group or no longer may, and a workflow added to or removed from its list;
- a runner in the runner group, or registered to the repository, that is neither in the [slot ledger](#the-slot-ledger) nor accepted by the record, even when its name looks like one Hydra gives or is the name of one of the fleet's slots whose runner the ledger recorded under another id;
- a secret-bearing pool whose runner group allows public repositories or whose repository is public;
- a pool the record does not hold, or holds with another URL or runner group.

It exits with code 1 when any pool has a finding or the home has no record. Put the setting back, or run `hydra guard record` to accept the change. A runner Hydra mints is named after its slot, and the ledger records the slot before the runner is minted and the runner's id once it is, so a fleet's own runners are never findings; another fleet's runners are, so give each fleet runner groups of its own. Findings name runners and repositories by id; GitHub's names for them appear only in the command's output.

With `--json`, `guard check` writes `{"recordedAt", "ok", "pools"}`, each pool as `{"pool", "ok", "url", "scope", "forkPolicy", "findings"}`: `scope` is the runner group (`kind` `org`) or repository (`kind` `repo`) as read now, and each finding carries its `kind` (`changed`, `foreign-runner`, `public-access` or `unrecorded`), its `detail` and the GitHub `names` it concerns. A home without a record, or a GitHub refusal, gives the error document instead.

Reading runner groups, their repositories and runners needs the access [GitHub credentials](#github-credentials) list for organisation runners. Reading the fork pull request policy needs the `admin:org` scope for `gh`, or a GitHub App that may read the organisation's Actions settings; for a repository pool, admin access to the repository.

### serve

`hydra serve` runs this home's [pools](#pools) until it receives `SIGTERM` or `SIGINT`: it starts a fresh guest for each job their [demand sources](#demand-sources) bring and destroys it after the job, so no guest waits idle. Run one per fleet, as the fleet's account, beside the [host daemon](#host-daemon). It refuses to start without a fleet and pools, without an [alert sink](#alert-sinks), without a [guard record](#guard) or with one it cannot read, or when the [slot ledger](#the-slot-ledger) cannot be read.

For each pool it resolves the driver, as `auto` or as named, and finds what the pool needs: the `apple-container` driver needs `fleet.networks`, a `tart` pool the promoted [golden](#tart-goldens) of its guest and variant, and any other Linux pool the newest image that [`hydra image build linux`](#image) recorded for this host's architecture, with Docker when the pool asks for it. A `scaleset` pool needs the scale set `hydra pool add` recorded. A pool that lacks any of these is listed with the reason, takes no new jobs and raises `pool-unavailable`; the others are served. At start it creates the fleet's missing guest networks.

- Each slot asks the host daemon for a lease of the pool's class, priority and resources, and starts nothing until it has one. Then the driver creates and starts the guest, Hydra mints the slot's just-in-time runner and hands its configuration to the guest, and the slot follows the guest's runner through its job. After the job it copies the runner's log, at most 5 MiB, to `slot-logs/<slot>.log` in the home (`0600`, never for a secret-bearing pool), destroys the guest, checks that it is gone, removes the runner's registration and returns the lease. Every step but the mint is in the ledger before Hydra acts on it, through the [slot life cycle](#slot-life-cycle); the runner a mint returns is recorded right after it, and a crash in between is recovered on the next start.
- Guests are named `hydra-<fleet>-<pool>-<id>`, with six random lowercase letters and digits, and their runners take the same name.
- When a pool wants fewer slots than it has, it first withdraws slots that wait for a lease, newest first, and then retires online runners that have no job: it removes the runner's registration first and destroys the guest only once GitHub has let it go, so a runner that has just taken a job keeps it. A slot withdrawn after its lease was granted returns the lease. While a pool's demand source is still connecting, waits out another session or retries after an error, the pool neither starts nor retires slots, because it does not know the demand.
- A start or a mint that fails, a guest that disappears, a runner not online within 2 minutes and a job past the pool's `maxJobMinutes` send the slot to be destroyed. A guest that cannot be destroyed or verified gone keeps its lease, raises `slot-undestroyed` and is tried again every 15 minutes. Three quarantined slots of a pool in a row mark it degraded (`pool-degraded`): it takes no new jobs until `serve` restarts. Slots carried over from before the start do not count, so guests lost to a host restart do not degrade their pool. A runner that exits asking for a newer version raises `runner-update-required`.
- Every minute it reads each driver's health; a driver with an error takes no new guests until it recovers (`driver-unavailable`), and running guests keep their jobs.
- Before its pools take a job, and every 5 minutes after, it runs [`hydra guard check`](#guard)'s comparison, reading the record again each time. A pool with a finding is drained: it takes no new jobs, a `scaleset` pool advertises no capacity, slots still waiting for a lease are withdrawn and online runners without a job are retired, while busy slots finish their jobs. Each new finding raises `guard-drift`, or `foreign-runner` for a runner Hydra did not mint, once; the pool takes jobs again, without an alert, once a check finds it as recorded, after the setting is put back or `hydra guard record` has accepted it. A guard record that cannot be read drains every pool. Until a check has read GitHub, every pool takes no new jobs. A check that cannot read GitHub is tried again after a minute and changes nothing once an earlier check succeeded; three in a row raise `guard-failed`.
- The host daemon decides what starts. While it does not answer, slots wait for their lease, scale-set pools advertise no capacity and running guests continue. Each time the fleet connects it reports the slots it holds leases for, so a restarted daemon counts them again, and returns leases whose slots have ended.
- Every minute it asks the host daemon for the [free disk space](#disk-space) state. It [prunes](#prune) when it starts, once a day, at once when the state gets worse than `normal` and hourly while it stays there, and raises `disk-pressure` each time the state gets worse. It writes the images it starts guests from to `serving.json` in the home, so a prune never removes them. While the ledger still holds guests from an earlier run, it adds the images that run wrote there, and when it stops it removes the file only if no guest remains. If it cannot read the file while such guests remain, its prunes keep every image.

Every 5 minutes, starting at launch, `serve` reconciles the fleet with GitHub and the host, and acts only on positive evidence:

- It lists the runners of each organisation or repository its pools use. A registration whose slot has ended in the [ledger](#the-slot-ledger), left by a guest that did not finish a job or by a crash between minting and recording, is deleted by its id; when the slot recorded no runner or another id, a `scaleset` pool first checks that the registration belongs to its own scale set. A registration named like one of the pool's slots that the ledger does not hold is deleted only when it is offline, idle and in the pool's own scale set on two rounds in a row; anything else, including every name Hydra does not give, is reported once in the log and left alone.
- A registration that GitHub still reports busy, whether found here or left when a slot was destroyed, is tried again every 30 seconds until GitHub lets it go; after 15 minutes it raises `registration-refused` once.
- An online slot whose runner GitHub no longer lists is retired, as when demand drops, once two lookups by id at least 3 minutes apart both find it gone. A busy slot is never touched, and a lookup that fails changes nothing.
- It lists the scale sets in the runner groups of its recorded scale sets, the guests of each driver, and the fleet's guest networks. A scale set named `<fleet>-<pool>-<host>` with this host's id that no record of this home holds, a guest with the fleet's prefix that the ledger does not hold or whose slot has ended, and a network with the fleet's prefix outside its range are reported once seen on two rounds in a row: they raise `foreign-scale-set`, `foreign-guest` or `foreign-network`, every pool is marked degraded and takes no new jobs until `serve` restarts, and Hydra leaves the object alone. Scale sets of other hosts are not reported.
- A round in which any listing or lookup fails is logged; three such rounds in a row raise `reconcile-failed` once.

Stopping leaves every guest running and closes each scale set's session; the scale sets stay. On the next start `serve` replays the ledger and picks up each slot where it was: a slot waiting for a lease asks again and gets the lease it already holds; a slot that was being prepared is destroyed; a slot whose runner was minted but not recorded mints again under its name, which removes the earlier registration of that name in the same scale set; online and busy slots are adopted and followed to the end of their job; slots being destroyed are destroyed. Log lines go to standard output, and alerts to the sinks, through the [rate limits](#rate-limits).

- `--socket <path>` ask the host daemon on this socket (default `/var/run/hydra/<fleet id>.sock`)

### alerts

`hydra alerts set` chooses where Hydra sends [alerts](#alert-sinks), and `hydra alerts test` checks that they arrive.

- `hydra alerts set discord --webhook-file <path>` sends alerts through a Discord webhook whose URL the file holds.
- `hydra alerts set discord --bot-token-file <path> --channel-id <id>` posts them as a Discord bot, whose token the file holds, to the channel with that id.
- `hydra alerts set command --argv <json>` runs a fixed command for each alert, given as a JSON array such as `'["/usr/local/bin/notify", "--from", "hydra"]'`.

`set` checks the secret file's owner and mode and that it holds a webhook URL or a bot token, or that the command's program is an executable file, then writes the sink to `config.json` beside the other one. It never prints a secret. Setting the Discord sink replaces the webhook or bot set before.

`hydra alerts test` sends one test alert to each sink and prints, per sink, the HTTP status and Discord's message id, or the command's exit code. It exits with code 1 when any sink did not take the alert. It writes nothing and leaves the [alert queue](#delivery) alone.

- `--sink <discord|command>` test only that sink
- `--burst <n>` raise n test alerts, up to 50, each for a pool of its own, through the [rate limits](#rate-limits); Discord receives at most 10 of them and one digest of the rest, which `test` sends at once rather than at the end of the window

### migrate

`hydra migrate --dry-run` prints the [pools](#pools) that the 0.x profiles in this home map to, as a `pools` object for `config.json`, and writes nothing. Without `--dry-run` it refuses. Each GitHub profile for macOS or Linux becomes one pool:

- its name is the profile's name in lowercase words joined by hyphens, with `-2`, `-3` and so on added when `config.json` already has a pool of that name;
- its URL is written as `https://github.com/<org>` or `https://github.com/<owner>/<repo>`;
- its labels are the ones a 0.x runner registered with: `self-hosted`, the system (`macOS` or `Linux`) and this host's architecture (`ARM64` or `X64`), then the profile's labels, each once;
- an organisation profile keeps its runner group, or gets `Default`, the group its runners joined without one; a repository profile drops it;
- `driver` is `auto`, and `demand` is `poll` for macOS guests and `scaleset` for Linux guests;
- the ceiling is the profile's runner count, but at most 2 for macOS guests, which `auto` puts in VMs;
- `resources` start at 2 CPUs, 4096 MiB and 30 GiB for Linux and at 4 CPUs, 8192 MiB and 60 GiB for macOS;
- every pool is secret-bearing, because 0.x runners share one host user, so any job could read what another left behind.

GitLab and Windows profiles are listed with the reason and skipped. The runner name prefix, `directory`, `jobHooks`, `overwrite` and `run` have no pool equivalent, because every job gets a fresh guest. The printed pools pass the checks `config.json` gets once a [`fleet`](#pools) is set. [Migrating from profiles](migrating.md) covers what to review in them and the steps that follow. With `--json`, stdout carries `{"pools": {…}, "skipped": [{"profile", "reason"}]}` and the per-profile notes go to stderr.

- `-n, --dry-run` print the pools, write nothing

### image

`hydra image build linux` builds the [Linux runner image](#linux-runner-image) that container drivers start guests from, then records its digest in `images/` of the [Hydra home](#hydra-home). It writes the Containerfile and the guest files to a private temporary directory, builds them with `container build` on macOS or `podman build` on Linux, removes the directory and reads the image's digest with `image inspect`. The build may run for up to an hour and the inspect for up to a minute; a tool that runs longer is stopped. On success it prints the digest-pinned reference, for example `localhost/hydra/runner-linux@sha256:…`, and writes a `0600` record named after the digest with the tag, architecture, variant, builder and runner version. A failed build or an image without a `sha256` digest records nothing and exits with code 1.

- `--docker` add Docker Engine and buildx for jobs that need Docker; the tag becomes `runner-linux-docker`
- `--arch <arm64|amd64>` the image's architecture (default: this host's)
- `--builder <container|podman>` the build tool (default: `container` on macOS, `podman` on Linux)
- `-n, --dry-run` print the Containerfile and the build command, build and record nothing

`hydra image build macos --base <image@sha256:digest>` and `hydra image build tart-linux --base <image@sha256:digest>` build a [Tart golden](#tart-goldens), the VM the `tart` driver clones for each guest, and record it as a candidate in `goldens/` of the home. The base must be a registry reference pinned by its `sha256` digest. `--secret-bearing` builds the golden for secret-bearing pools, with RAM disks for the runner's home and temporary files; `-n, --dry-run` prints the provisioning script and the commands and clones nothing.

`hydra image list` prints each recorded golden with its state (`candidate`, `promoted` or `previous`), guest, variant, base and the SHA-256 of its disk. With `--json`, stdout carries `{"goldens": [...]}`, newest first, each golden as its record in `goldens/`: `name`, `status`, `guestOs`, `variant`, `base`, `runner`, `builtAt`, `promotedAt` once promoted, and `sha256` with the `disk` and `config` hashes.

`hydra image promote <golden>` makes a candidate the golden that new guests of its pools start from, after it hashes the golden's disk and configuration again and finds them equal to the hashes recorded at build; the golden it replaces becomes `previous`. A golden for secret-bearing pools is promoted only with `--approve <sha256>`, the SHA-256 of its disk that `hydra image list` shows, so it changes only when its owner has looked at it. Hydra never promotes a golden on its own.

### prune

`hydra prune` lists the runner images and slot logs that Hydra recorded and no longer needs, and removes nothing; `hydra prune --yes` removes them. `hydra serve` runs the same prune on its own schedule (see [disk space](#disk-space)).

- An image is listed only when `hydra image build` recorded it in `images/` of the home, the record is a regular file owned by this user and writable by no one else, and its digest-pinned reference names Hydra's runner image. Of each builder, architecture and variant the newest two are kept, and so is every image `serving.json` names. When `serving.json` cannot be read, every image is kept.
- A listed image is deleted by its digest-pinned reference with the tool that built it (`container image delete` or `podman image rm`), which may run for up to two minutes; its record is removed only after the tool succeeds, so an image the tool would not delete stays listed for the next prune.
- A slot log is listed when it is a regular file named `hydra-<fleet>-<pool>-<id>.log` in `slot-logs/` of the home, for this home's fleet, and was last written more than 14 days ago. A `slot-logs/` that others can write is left alone.
- Hydra never deletes an image, file or directory it did not record, and never follows a link.

It prints what it removed and each item it could not remove, and exits with code 1 when any item could not be removed.

- `-y, --yes` remove what the dry run lists

With `--json`, stdout carries `{"images", "logs", "kept", "notes"}`: each listed image as `{"path", "record"}`, its record file and the image record; each listed slot log as `{"name", "path", "bytes", "modifiedAt"}`; each kept image as `{"reason", "record"}`, with `reason` `current`, `previous`, `serving` or `serving-unknown`; and `notes` for what was left alone. With `--yes` it adds `removed`, `{"images", "logs", "freedBytes", "failed"}`, each failure as `{"item", "detail"}`.

### host

`hydra host serve` runs the [host daemon](#host-daemon), the one service that decides which guests may start on this host. It reads the [host budget](#host-budget-file) (`--budget`, default `/etc/hydra/host.json`), opens one socket per fleet and grants leases until it receives `SIGTERM` or `SIGINT`, when it closes the sockets and exits with code 0; recorded leases stay in the lease file. It runs as root on macOS, where it reads memory pressure, CPUs and load with `sysctl`, free and inactive memory with `vm_stat` and free disk space with `statfs`, and keeps the [pf anchor](#pf-anchor) loaded with `pfctl`. It does not read `config.json`. It refuses to start, naming the fix, when the budget is invalid, a fleet's account has no user id, is root or shares its user id with another fleet's account, the live state cannot be read, a directory is writable by others, another daemon answers on a fleet's socket, or the lease file cannot be read or names a fleet the budget no longer lists.

- `--budget <path>` read the host budget from this file

`hydra host status` asks the daemon on this fleet's socket (`/var/run/hydra/<fleet id>.sock`, from `fleet.id` in `config.json`) for the budget and what it has committed, the host's live state, this fleet's weight, highest priority and ceilings, its leases, its waiting requests with what each waits for, the [offers](#offers) it makes this fleet's scale-set pools, and the totals of the other fleets without their names. It exits with code 1 when the daemon does not answer.

- `--socket <path>` ask the daemon on this socket

With the global `--json`, stdout carries the daemon's answer as one JSON document.

### host-budget

`hydra host-budget print` prints the [host budget](#host-budget-file) with every default filled in, as JSON. `hydra host-budget check` validates it and prints each fleet's account, weight, highest priority and ceilings, and the vCPU this host's cores allow; when `config.json` names a fleet, it also checks that fleet's pools against its share. A pool fails when its fleet may not lease the pool's class or when one guest needs more memory or vCPU than the whole budget; it gets a warning when the fleet's ceiling or highest priority is below the pool's own. The command exits with code 1 on a failure. Both read the file named by `--budget` (default `/etc/hydra/host.json`); the daemon reads the budget only when it starts, so run `check` before restarting it.

- `--budget <path>` read the host budget from this file

With `--json`, `check` writes `{"path", "budget", "cores", "cpuLimit", "fleet", "pools", "findings", "ok"}`: the budget with its defaults, this host's cores and the vCPU they allow, the fleet and its pool names when `config.json` names a fleet (otherwise no `fleet` and no pools), and each finding as `{"level", "detail"}` with `level` `error` or `warning`. A budget file that cannot be read gives the error document instead.

### net

`hydra net print` prints the [pf anchor](#pf-anchor) rendered from the [host budget](#host-budget-file) (`--budget`, default `/etc/hydra/host.json`) and this host's current interfaces, exactly as the host daemon would load it. It needs no root, changes nothing, and its output can be checked with `pfctl -nf`.

- `--budget <path>` read the host budget from this file

`hydra net verify` asks the host daemon on this fleet's socket to check pf now (or within the last 5 seconds): whether pf is enabled and the daemon holds an enable reference, whether the main ruleset still carries the system's `anchor "com.apple/*"` point, and whether the loaded anchor reads back as rendered. It prints the anchor's state, the guest bridges, the last change made outside the daemon and every finding with its fix, and exits with code 1 unless the anchor holds without problems, or when the daemon does not answer or loads no anchor.

- `--socket <path>` ask the daemon on this socket (default `/var/run/hydra/<fleet id>.sock`)

With the global `--json`, stdout carries the daemon's answer as one JSON document, `{"anchor", "state", "enforced", "reference", "bridges", "checkedAt", "loadedAt", "lastDrift", "findings"}` with `state` `ok`, `failing` or `off`, and the exit code is the same as without it.

### toolchain

`hydra toolchain print --integrity <sha512-…>` lists the artefacts of the [host toolchain](#host-toolchain) to download, one per line as `<file> <algorithm> <digest> <url>`: Bun, Apple container's signed installer package, Tart and softnet from their GitHub releases, pinned by SHA-256, and this version of Hydra from the npm registry, checked by the sha512 integrity the registry publishes for it. Hydra cannot pin its own tarball, so `--integrity` is required: read it with `npm view @r5n/hydra@<version> dist.integrity`. Download them as an unprivileged account and check each digest:

```sh
hydra toolchain print --integrity "$integrity" | while read -r file algorithm digest url; do
  curl -fsSL -o "$file" "$url" && echo "$digest  $file" | shasum -a "${algorithm#sha}" -c - || exit 1
done
```

With `--script` it prints the install script for root instead. Review it, then run it with `sudo sh`. It changes nothing unless it runs as root on macOS on Apple silicon, the group exists, the stage directory is a directory rather than a link, and `/opt`, `/opt/hydra` and `/usr/local`, where they exist, are directories owned by root that only root can write. It refuses a staged file that carries `com.apple.quarantine`, copies each file into a private directory under the prefix and checks its digest there, and accepts the Apple container package only when `pkgutil --check-signature` reports it signed for distribution by Apple's container team. It then installs Bun, Hydra, the `hydra` wrapper and Tart under `/opt/hydra` owned by `root:wheel` and writable only by root, removes any access control lists there, installs softnet setuid root and runnable only by `--group`, installs Apple container under `/usr/local`, refuses a quarantined file under the prefix and records the SHA-256 of every installed file in `/opt/hydra/etc/toolchain.sha256`. Hydra never runs it and never upgrades itself or its tools: a new version is a new list, a new script and a new review.

- `--integrity <sha512-…>` the npm registry's integrity of this Hydra version's tarball
- `--script` print the install script for root
- `--stage <path>` with `--script`: the absolute path of the directory holding the downloads
- `--group <name>` with `--script`: the group that may run softnet, the own group of the fleet account that runs macOS VMs; `wheel`, `admin`, `staff` and `everyone` are refused

`hydra toolchain verify` reads `/opt/hydra/etc/toolchain.sha256` and checks that every recorded file still has its checksum, that Hydra's wrapper, Bun, softnet, Tart, this version of Hydra and Apple container's `container` are recorded, and that every one of them, and every directory above it, is owned by root and writable by no other user, following every link to its target and checking each link and directory on the way. Softnet must be owned by root with mode `4750`. It applies the same check to everything in `/opt/hydra/bin` and `/usr/local/bin`, the directories of the services' `PATH` outside the sealed system volume, so a link there into a directory another account can write (a Homebrew prefix, an application its admin installed) fails, and to every `org.r5nlabs.hydra.*.plist` in `/Library/LaunchDaemons`, which must also carry no `com.apple.quarantine`. It prints each problem with its fix and exits with code 1 when there is one, or when no toolchain is installed.

With `--json`, stdout carries `{"prefix", "installed", "manifest", "files", "unreadable", "findings", "ok"}`, even when no toolchain is installed: `files` counts the recorded files that match, `unreadable` lists those this account could only check by owner and mode, and each finding, the LaunchDaemons' included, is `{"path", "detail", "fix"}`.

### service

`hydra service print` prints the LaunchDaemon property list that runs `hydra serve` for this home's fleet. It needs `fleet.id` in `config.json` and refuses to run as root. The job runs as the account that printed it (`UserName`, read from the account's directory entry, never from the caller's environment) with only `PATH`, `HOME` from the directory entry, `HYDRA_HOME` and `TART_NO_AUTO_PRUNE=1` in its environment. `hydra service print --host` prints the one for `hydra host serve`, which runs as root with only `PATH` and `HOME=/var/root`. See [services](#services) for every key.

- `--host` print the host daemon's property list
- `--budget <path>` with `--host`: pass this host budget file to the daemon
- `--socket <path>` for a fleet: pass this host daemon socket to `hydra serve`
- `--script --stage <path>` print the root script that installs the reviewed property list from the stage directory and loads it

The script refuses the staged file when it carries `com.apple.quarantine` (launchd refuses such property lists) or when its SHA-256 differs from the property list this Hydra renders, then checks it with `plutil -lint`, stops a loaded job of the same label and waits up to 90 seconds for it to go, installs it as `root:wheel` `0644` in `/Library/LaunchDaemons`, checks the installed copy for the attribute again and loads it with `launchctl bootstrap system`.

### legacy

`hydra legacy` holds Hydra's 0.x model: profiles of persistent runners that share one host user. Profiles are deprecated in favour of [pools](#pools), and each profile command warns so when it runs; [migrating from profiles](migrating.md) moves a fleet over without cutting off a job. The profile commands ignore pools, and [`hydra serve`](#serve) ignores profiles.

Hydra 1.0 moved the 0.x commands under `legacy`: `hydra init` is now `hydra legacy init`, and the same holds for `create`, `start`, `status`, `reconcile`, `logs`, `cleanup`, `update`, `remove` and `profile`. `hydra stop` is now `hydra legacy halt`, because `hydra legacy stop` is the [retirement step](#retiring-a-0x-fleet) that stops only drained runners, each once it is idle. Run under its old name, each of these commands exits with code 1 and names its new one, without reading `config.json`.

#### legacy init

`hydra legacy init [url]` writes a profile to `config.json` in the [Hydra home](#hydra-home), creating the home with mode `0700` if it does not exist. The first profile becomes the default. Run with no arguments it opens an interactive form; when any positional or piped input is involved the URL is required.

- `-p, --profile` profile name (default: `default`)
- `-n, --name` base name for runners (default: `runner`); it must start with a letter or digit and hold only letters, digits, `.`, `_` and `-`, so a name such as `../x` or a blank name is refused with exit code 2
- `-c, --runners` number of runners (default: 1)
- `-l, --labels` comma-separated extra labels
- `-f, --force` overwrite an existing profile; the profile keeps its runners `directory`, so the runners it already has stay reachable

#### legacy create

`hydra legacy create [profile] [count]` downloads the latest `actions/runner` release (once per version, shared across runners), then registers runners named `<name>-1`, `<name>-2`, … and installs their [job hooks](#job-hooks). It tops up to the target count: if the profile already has enough runners recorded, it does nothing. `count` overrides the profile's `numberOfMachines`.

#### legacy start / halt

`hydra legacy start [profile] [ids...]` launches each runner's `run.sh` as a detached background process and records its pid. A runner whose directory is missing, holds no `.runner` file or has no `run.sh` is reported and skipped; the others still start and the command exits 1. `hydra legacy halt [profile] [ids...]` stops them at once, even a runner in the middle of a job: it sends `SIGTERM` to each runner's process group and waits, up to 30 seconds per runner, until `run.sh` and every `Runner.Listener` and `Runner.Worker` running from its directory have exited; only then does it delete the `.pid` file. A runner that is still exiting after that is reported and the command exits 1. Omit the ids to target every runner in the profile; omit the profile to use the default. Runners do not survive a reboot — run `hydra legacy start` again.

Hydra trusts a `.pid` file only when the process it names started when the file was written. A `.pid` naming a process that has exited, or a process that started later, as after a reboot that reused the pid, is stale: `status` does not report the runner as running, `halt` deletes the file without signalling anything, and `start` replaces it and launches the runner.

Each runner starts with a minimal environment rather than the shell's: `HOME`, `PATH`, `SHELL`, `USER`, `LOGNAME`, `TERM`, `TMPDIR`, `TZ`, `LANG`, `LC_*` and the proxy variables (`HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` and their lowercase forms). Tokens and other secrets in the shell that runs `hydra legacy start` never reach jobs. Put anything else a job needs in the runner's `.env`.

#### legacy status

`hydra legacy status` lists every profile's runners with their state (`running` with pid, `registered`, or `unknown`). State is determined locally from pid liveness and the runner's `.runner` file; no API calls.

- `-g, --github` also lists the runners registered on GitHub for each organisation or repository the profiles use, and compares them with the runners in this home

With `--github`, each runner gets one line per organisation or repository. A runner in both places shows its local state, GitHub's status (`online` or `offline`, `idle` or `busy`) and its GitHub id. A runner only in this home is marked `not on GitHub`. A runner that `config.json` records but whose directory is gone or holds no `.runner` file is shown as `recorded, no runner here`, with its registration if GitHub still lists one. Such a registration is marked `stale` when [`hydra legacy reconcile`](#legacy-reconcile) would delete it, and `left alone` with the reasons otherwise. A registration that nothing in this home records is always `left alone`. Hydra matches a runner to its registration by the id in its `.runner` file, or in `config.json` once that file is gone, and by name when neither records an id. Every directory under a profile's `directory` counts as a runner of this home, even when `config.json` has no record of it and it has no `.runner` file yet. Profiles share one runners directory by default, so a recorded runner appears only under its own profile's organisation or repository, and a directory nothing records appears under the one its `.runner` file names; a directory without a usable `.runner` appears under every organisation or repository whose profiles use that runners directory. Each directory appears at most once per organisation or repository, and its name still protects registrations of that name everywhere. When another Hydra home's `config.json` cannot be read, `status --github` names it and marks nothing stale.

#### legacy reconcile

`hydra legacy reconcile` deletes registrations that GitHub still lists for runners this home records but no longer has, for example after a runner directory was deleted by hand. It compares the runners as `status --github` does and deletes a registration, by its id, only when all of these hold:

- `config.json` records the runner under a profile that uses the same organisation or repository, and its directory is gone or holds no `.runner` file;
- the registration has the id the record holds, or its name when the record holds no id (Hydra records the id when it creates a runner);
- GitHub reports it `offline` and not busy;
- its name is `<name>-<n>`, where `<name>` is the runner name of a profile that uses the same organisation or repository;
- no other runner in this home uses that name, and no other Hydra home that [`hydra doctor`](#doctor) would list records a runner with it.

Everything else is reported and left alone: registrations that nothing in this home records, even when their name looks like one Hydra gives (runners of other hosts, homes, fleets or tools), online and busy runners, and runners in this home that GitHub does not list. Right before each delete Hydra checks that the runner's directory still holds no `.runner` file, then reads the registration again by id and keeps it if it has gone, changed its name, come online or started a job; GitHub itself refuses to delete a runner that is running a job. Any API error while listing stops the command before anything is deleted, and so does another home whose `config.json` cannot be read, with or without `--dry-run`.

- `-n, --dry-run` list what would be deleted, delete nothing
- `-y, --yes` delete without a confirmation prompt

Without either flag, `hydra legacy reconcile` asks for confirmation on a terminal; without a terminal, or with `--json`, it exits 2 and names `--yes`. Listing and deleting registrations needs the same access as minting tokens; see [GitHub credentials](#github-credentials).

#### legacy logs

`hydra legacy logs [id]` tails the newest job log (`Worker_*.log`) from the runner's `_diag` directory. If no job has run yet it falls back to the runner daemon log with a warning. The id can be omitted when there is exactly one runner.

- `-n, --lines` lines to tail (default: 100)
- `-r, --runner` show the runner daemon log (`Runner_*.log`) instead of the job log
- `-l, --list` list available log files with timestamps and sizes
- `-o, --open` open the log in `$EDITOR` (falls back to `open` on macOS); refused with `--json`

When more than one runner matches and no id is given, `logs` exits 2 and lists the ids.

#### legacy cleanup

`hydra legacy cleanup` frees disk space. By default it prunes `_diag` log files older than 7 days (always keeping the newest runner and worker log per runner) and removes shared runner versions no runner's `externals` link points to (the newest installed version is always kept). `_work` holds job checkouts and caches, so it is never cleaned by default — pass `-w` explicitly. Runners that are currently running are skipped for `_work` cleanup; the [workspace cleanup hook](#workspace-cleanup) clears each job's workspace while runners keep running.

- `-l, --logs` prune old `_diag` log files
- `-w, --work` delete `_work` contents of stopped runners
- `-s, --shared` remove unused shared runner versions
- `-d, --days` age threshold in days for log pruning (default: 7, or `cleanup.olderThanDays`)
- `-n, --dry-run` list what would be deleted with sizes, delete nothing
- `-y, --yes` clear `_work` without a confirmation prompt

Passing any of `-l`/`-w`/`-s` cleans only those targets; with none, the targets come from the `cleanup` config section (default: logs and shared). Clearing `_work` asks for confirmation on a terminal; without a terminal, or with `--json`, it needs `--yes` (or `--dry-run`) and exits 2 otherwise.

A shared version counts as in use when the `externals` link of any directory under a profile's `directory` points at it, recorded or not, so a runner that `create` is still registering keeps its version. If Hydra cannot read a runners directory or an `externals` link, it keeps every shared version, reports why and exits 1.

#### legacy update

`hydra legacy update` checks the latest `actions/runner` release and swaps the binaries of every runner on an older version; idle runners that were running are stopped, updated and restarted. A running runner that is running a job (a `Runner.Worker` runs from its directory) is left on its version, so its job is not cancelled; run `hydra legacy update` again once it is idle. A record whose directory is missing or holds no `.runner` file is skipped and never recreated; drop it with `hydra legacy remove`. `update` carries on with the other runners and exits 1 when it skipped or failed any. It also rewrites every runner's [job hooks](#job-hooks) from its profile, including runners already on the latest version. The runner reads `.env` only when it starts, so when a running runner's hook settings change, `update` prints the `hydra legacy halt` and `hydra legacy start` commands that restart it instead of interrupting its job.

#### legacy remove

`hydra legacy remove [profile] [ids...]` stops the runners, deregisters them from GitHub, and deletes their directories. It first prints what it will do to each runner. For each registered runner it mints the removal token before it stops the runner, so a credentials or permission problem leaves the runner and its job running. Naming the ids removes just those runners. Removing every runner of a profile, by naming none, asks for confirmation on a terminal (the default answer is no); without a terminal, or with `--json`, it needs `--yes` and exits 2 otherwise.

- `-n, --dry-run` print the plan, change nothing
- `-y, --yes` remove every runner of the profile without a confirmation prompt

A runner whose directory holds no `.runner` file can still be registered. `remove` asks GitHub by the recorded id, or by name when no id is recorded, and keeps the record while GitHub still lists it, pointing to [`hydra legacy reconcile`](#legacy-reconcile); once GitHub no longer lists it, `remove` drops the record.

#### legacy profile

- `hydra legacy profile list` — profiles with URL, OS, and created/running counts
- `hydra legacy profile default <name>` — set the default profile
- `hydra legacy profile remove <name> [--yes]` — remove a profile; if it has runners, stops and deregisters them first. It asks for confirmation on a terminal (the default answer is no); without a terminal, or with `--json`, it needs `--yes` and exits 2 otherwise.

#### Retiring a 0.x fleet

Five steps retire a fleet of persistent runners created by Hydra 0.x, one at a time, without cutting off a job, once [pools](migrating.md) serve its jobs. Select the fleet's home with `--home` or `HYDRA_HOME` (see [upgrading](#upgrading-from-012-or-earlier)). Each step acts only on runners it can prove belong to that home and checks that the step before it has finished:

1. `hydra legacy inventory` lists every runner the home records and every directory in a profile's `directory`, with its process state, GitHub's state (`online` or `offline`, `idle` or `busy`, its id and whether it is drained) and its binaries: `shared <version>` for Hydra's shared layout, `self-updated <version>` for a runner that replaced its own `bin` and `externals`, and `updates itself` when its `.runner` file does not disable updates. It changes nothing.
2. `hydra legacy drain` moves the runners into a runner group that no repository may use, so GitHub assigns them no new jobs. A job a runner is running keeps running.
3. `hydra legacy stop` stops drained runners, each only when GitHub reports it idle and no `Runner.Worker` runs from its directory.
4. `hydra legacy deregister` deletes the GitHub registrations of stopped runners by id.
5. `hydra legacy wipe` deletes the directories and records of runners that are stopped and that GitHub no longer lists.

Hydra treats a runner as this home's only when `config.json` records it under a profile that uses GitHub, its directory is a real directory directly inside that profile's `directory`, its `.runner` file records a runner id and the recorded name and names the profile's organisation or repository, and, while GitHub lists that id, it lists it under the same name. Every other runner, including a directory `config.json` does not record, is listed with the reason and left alone. A runner process counts as Hydra's only when the process recorded in its `.pid` file leads the process group of every `Runner.Listener` and `Runner.Worker` that runs from its directory; Hydra signals that process group and nothing else. A `.pid` file that names a live process while no runner runs from the directory, as after a restart that reused the pid, is reported as stale: `stop`, `deregister` and `wipe` leave that runner alone until you have checked the process and deleted the `.pid` file.

- `--group <name>` (inventory, drain and stop) the runner group drained runners move into (default: `hydra-drain`). `drain` creates it when it does not exist, with `selected` visibility and no repositories. Hydra refuses a group that is the default group, does not have `selected` visibility, allows public repositories or gives any repository access.
- `-n, --dry-run` (drain, stop, deregister and wipe) list what the step would do, change nothing
- `-y, --yes` (drain, stop, deregister and wipe) go ahead without a confirmation prompt; without either flag, a step asks on a terminal, and without one, or with `--json`, exits 2
- `-w, --wait` (stop) keep checking busy runners and stop each once its job has finished
- `--timeout <minutes>` (stop) how long `--wait` waits (default: 60)
- `--interval <seconds>` (stop) how often `--wait` checks (default: 15)

`stop` reads the drain group's runners once per check, then reads each idle runner again by id and lists the host's processes right before it sends `SIGTERM` to that runner's process group. It waits up to 30 seconds for the processes to exit and never sends `SIGKILL`. It exits with code 1 while any runner it found running is still running. `deregister` reads each registration again by id and deletes it only if GitHub still reports it offline and idle under the same name. `wipe` reads each runner by id first and goes ahead only on a 404. It deletes only the entries a 0.x runner creates (`bin`, `externals` and their versioned copies, the runner's shell scripts, `_diag`, `_work`, `_update`, `hydra-hooks`, `.pid`, `.env`, `.path`, `.runner`, the credential files and `.DS_Store`) and then the empty directory, deleting `.runner` only after everything else, so a wipe that fails part way can run again. Any other entry in any runner directory stops the wipe before it deletes anything; the shared runner versions are left for [`hydra legacy cleanup`](#legacy-cleanup). A record whose directory is missing is dropped once its runner is stopped and GitHub lists no runner under its recorded id or, without one, its name.

Runner groups belong to organisations, so runners of a repository profile cannot be drained: `legacy` lists them and leaves them running. Stop them with `hydra legacy halt` once they are idle; `deregister` and `wipe` then work as for any other runner. Listing, moving and creating runner groups needs the same access as listing runners; see [GitHub credentials](#github-credentials).

## Hydra home

Hydra keeps everything in one directory, the home, whichever directory it runs from:

| Path | Contents |
| --- | --- |
| `config.json` | profiles, Hydra's record of its runners, the cleanup settings, the fleet and its pools, and the alert sinks |
| `shared/github/<version>/` | one extracted runner release, shared by the runners |
| `runners/<id>/` | one directory per runner, where `hydra legacy init` points new profiles |
| `images/` | one record per runner image `hydra image build` built, named after its digest |
| `goldens/` | one record per [Tart golden](#tart-goldens): its base, variant, state and the SHA-256 of its disk and configuration (`0600`) |
| `tart/` | the `tart` driver's record of each guest it created (pool, guest, secrecy, the `tart run` process) and that process's output (`0600`) |
| `slot-logs/` | the runner log of each finished slot of a pool without secrets, `<slot>.log` (`0600`), which a [prune](#prune) removes after 14 days |
| `serving.json` | the images `hydra serve` starts guests from, kept while any of its guests remain, which a [prune](#prune) keeps (`0600`) |
| `ledger/slots.jsonl` | the [slot ledger](#the-slot-ledger): every change in each pool slot's life, one JSON line per change |
| `ledger/scalesets.json` | the id, name, runner group and labels of each pool's scale set, written by [`hydra pool`](#pool) (`0600`) |
| `ledger/guard.json` | each pool's runner group or repository settings, fork pull request policy and accepted runners, written by [`hydra guard record`](#guard) (`0600`) |
| `alerts/` | `queue.json`, the alerts waiting for a sink and the state of the rate limits (directory `0700`, file `0600`) |

The home is the first of:

1. `--home <path>`, anywhere on the command line;
2. the `HYDRA_HOME` environment variable;
3. `~/.hydra`.

The path must be absolute. Hydra refuses a relative one rather than resolving it against the working directory.

Every command reads `config.json` strictly. If the file cannot be read or is not valid JSON, if a profile lacks its `url`, `name`, `directory`, `os` or `provider`, if a runner record lacks its `id`, `profile` or `directory`, or if a known field has the wrong type, the command stops with exit code 1 and names the problem. A `fleet` or `pools` section that breaks a rule in [pools](#pools), or an `alerts` section that breaks one in [alert sinks](#alert-sinks), stops every command the same way. The settings inside a profile's `jobHooks` are checked when a command installs or reports the hooks. Hydra never falls back to an empty configuration, so it cannot overwrite a damaged file or lose track of registered runners. `--help` and `--version` still work, and `hydra doctor` still lists the homes it finds before it reports the problem.

When the working directory holds a `.hydra` directory with a `config.json` that is not the home in use, and neither `--home` nor `HYDRA_HOME` selects a home, Hydra cannot tell which fleet you mean. Commands that change runners, pools or the configuration (among them `serve`, `pool add`, `legacy init`, `legacy create`, `legacy start`, `legacy halt`, `legacy update`, `legacy remove`, `legacy cleanup`, `legacy profile remove`, `legacy profile default`, and interactive mode) refuse to run and name both homes. Help and `--version` work anywhere. `--help` prints help wherever it appears before `--`, so `hydra --help legacy halt default` shows the options of `legacy halt` and runs nothing. `legacy status`, `legacy logs`, `legacy profile list` and `migrate` run against the home in use and warn that they are ignoring the other one, and `hydra doctor` lists it. Once a home is selected explicitly, every command runs and warns about the ignored one.

### Upgrading from 0.12 or earlier

Hydra 0.12 and earlier kept the home in `.hydra` of the working directory, so each directory had its own fleet. A fleet created from your home directory is already at `~/.hydra` and needs no change. For a fleet created anywhere else, point Hydra at its directory, for example in your shell profile:

```sh
export HYDRA_HOME=/path/to/fleet/.hydra
```

Those versions wrote relative paths such as `.hydra/runners`. In a home named `.hydra`, Hydra resolves a relative `directory` against the directory that holds the home, which is the working directory the earlier version ran in, so the fleet works from any directory. In a home with any other name, a relative `directory` resolves against the home itself. A command that saves the profiles, such as `hydra legacy init` or `hydra legacy profile remove`, writes these paths as absolute ones; commands that change only runner records or the default profile leave them as they are. Leave the home where it is: registered runners and their `externals` links record absolute paths. With more than one fleet, run `hydra doctor` to list them and select each with `--home`. To retire a fleet instead, follow [retiring a 0.x fleet](#retiring-a-0x-fleet).

## Configuration

`config.json` in the [Hydra home](#hydra-home). Hydra writes it. It holds the [pools](#pools) and their `fleet`, the [alert sinks](#alert-sinks), the optional [GitHub credentials](#github-credentials) and, for a 0.x fleet, its [profiles](#profiles).

### Pools

A pool runs every job it takes in a fresh guest that a [slot driver](#slot-drivers) creates for that job and destroys afterwards, so no guest waits idle. Pools live in `config.json` beside a `fleet`, whose `id` names the fleet's guests and scale sets. Hydra checks both sections whenever it reads `config.json`; [`hydra serve`](#serve) runs the pools, and the [`hydra legacy`](#legacy) commands ignore them. [`hydra pool add`](#pool) writes a pool, and [`hydra migrate --dry-run`](#migrate) prints pools for the profiles in a home.

```json
"fleet": { "id": "acme", "networks": { "range": "10.64.0.0/22", "subnetPrefix": 24 }, "dns": ["1.1.1.1"] },
"pools": {
  "linux": {
    "url": "https://github.com/acme",
    "runnerGroup": "ci",
    "labels": ["self-hosted", "Linux", "ARM64", "acme-linux"],
    "guestOs": "linux",
    "driver": "apple-container",
    "demand": "scaleset",
    "ceiling": "none",
    "resources": { "cpus": 2, "memoryMiB": 3072, "diskGiB": 30 }
  },
  "release": {
    "url": "https://github.com/acme",
    "runnerGroup": "release",
    "labels": ["self-hosted", "macOS", "ARM64", "acme-release"],
    "guestOs": "macos",
    "driver": "tart",
    "demand": "poll",
    "ceiling": 2,
    "resources": { "cpus": 8, "memoryMiB": 10240, "diskGiB": 60 },
    "secretBearing": true,
    "maxJobMinutes": 150,
    "priority": 100
  }
}
```

The `fleet` takes two optional settings for its container guests. `networks` is the private IPv4 range (inside 10.0.0.0/8, 172.16.0.0/12 or 192.168.0.0/16) and subnet prefix, from /16 to /28, that the [Apple container](#apple-container) driver splits into the fleet's guest networks; [`hydra serve`](#serve) needs it for pools on that driver. `dns` lists the public IPv4 DNS servers the guests use, `1.1.1.1` by default.

| Setting | Default | Meaning |
| --- | --- | --- |
| `url` | required | `https://github.com/<org>` or `https://github.com/<owner>/<repo>`, exactly: no credentials, port, query, trailing slash or `.git` |
| `runnerGroup` | required for an organisation | The name of the organisation's runner group the pool's runners join, which decides the repositories whose jobs can reach the pool. It holds no control characters. Repository runners belong to no group, so a repository pool must not set it |
| `labels` | required | The pool's full label set, `self-hosted` and the system and architecture labels included. Labels hold no commas, control characters or surrounding spaces and appear once each; GitHub compares them without case |
| `guestOs` | required | `linux` or `macos` |
| `driver` | required | A driver from [slot drivers](#slot-drivers), or `auto` |
| `demand` | required | `scaleset`: the pool takes jobs from a runner scale set with its labels in its runner group, so GitHub decides which jobs reach it. `poll`: the pool looks for queued jobs that its labels match in the repositories its runner group admits, for pools whose fixed slots share capacity, such as macOS VMs |
| `ceiling` | required | The most jobs the pool runs at once, a positive whole number, or `none` for no limit of its own; the host may admit fewer |
| `resources` | required | `cpus`, `memoryMiB` and `diskGiB` for each guest, positive whole numbers |
| `docker` | `none` | The Docker the jobs need in their guest: `none`, `limited` (no iptables, no binfmt emulation) or `full` |
| `foreignArch` | `false` | The jobs run binaries built for another architecture, such as amd64 on arm64 |
| `guiSession` | `false` | The runner needs a desktop session |
| `secretBearing` | `false` | The jobs may hold secrets |
| `allowWeakerIsolation` | `false` | Lets a secret-bearing pool use a driver that isolates jobs with a user-space kernel rather than a VM |
| `maxJobMinutes` | `120` | The longest a job may run, from 1 to 7200 minutes (GitHub's limit for a self-hosted job is five days) |
| `priority` | `50` | From 0 to 100; pools with a higher priority get capacity first when several wait for it, and a queued job that several `poll` pools could take counts for the one with the highest |

Hydra also refuses, naming the pool and the setting:

- a fleet `id` other than lowercase letters and digits, without hyphens so that no fleet's names begin with another fleet's prefix, or longer than 16 characters; a pool name other than lowercase letters and digits in words joined by single hyphens, or longer than 24 characters; and pools without a fleet;
- any setting not listed here, in a pool, in its `resources` or in `fleet`;
- a named driver that runs no guests of the pool's `guestOs` or lacks what the pool needs: Docker at the level it asks for, other architectures, a desktop session, or the isolation a secret-bearing pool needs (`native` never serves one, and `podman-gvisor` only with `allowWeakerIsolation`);
- `allowWeakerIsolation` on a pool that is not secret-bearing;
- a macOS guest pool whose driver puts each guest in a VM (`tart`, or `auto`, which picks `tart` for macOS guests) with no ceiling or a ceiling above 2, the macOS VMs a host may run at once.

`auto` takes the first driver for the host that meets the pool's needs, in the order under [slot drivers](#slot-drivers). Whether a host can run a driver depends on the host, so `hydra driver list` names what `auto` picks there and `hydra driver check` reports what a driver still needs.

### Profiles

The `profiles` section, which the [`hydra legacy`](#legacy) commands, [`hydra migrate`](#migrate) and [`hydra doctor`](#doctor) read, is safe to edit by hand:

```json
{
  "defaultProfile": "default",
  "profiles": {
    "default": {
      "url": "https://github.com/owner/repo",
      "name": "runner",
      "numberOfMachines": 2,
      "labels": "macOS,ARM64",
      "directory": "/home/ci/.hydra/runners",
      "jobHooks": {
        "dns": {
          "enabled": true,
          "hosts": ["github.com", "api.github.com", "objects.githubusercontent.com", "pipelines.actions.githubusercontent.com"],
          "timeoutSeconds": 120
        },
        "workspaceCleanup": { "enabled": true, "keepToolCache": true }
      },
      "os": "osx",
      "provider": "github",
      "overwrite": false,
      "run": false
    }
  },
  "runners": []
}
```

`os` is one of `osx` | `linux` | `windows` (auto-detected by `hydra legacy init`). An optional `runnerGroup` string is passed through to `config.sh --runnergroup`; runner groups only apply to organisation runners. The `runners` array is Hydra's record of what it created — leave it alone.

An optional `cleanup` section controls `hydra legacy cleanup` and automatic cleanup:

```json
"cleanup": { "auto": true, "intervalHours": 24, "olderThanDays": 7, "targets": ["logs", "shared"] }
```

All fields are optional; the values above (with `auto: false`) are the defaults. With `auto` enabled, `hydra legacy start` and `hydra legacy update` run a cleanup afterwards whenever the last run is more than `intervalHours` ago. Automatic runs never prompt and only touch the configured `targets` — `work` only if you list it explicitly. Hydra records `lastRun` itself; leave it alone.

The `url` is either a repository URL (`https://github.com/owner/repo`) or an organisation URL (`https://github.com/org`). Repository URLs mint tokens from the repository endpoint and organisation URLs from the organisation endpoint; [GitHub credentials](#github-credentials) lists the access each needs.

## Alert sinks

Alerts tell the operator when a pool needs a person: a quarantined slot, a degraded or unavailable pool, a guest Hydra could not destroy, free disk space leaving its normal state, a runner registration or guest Hydra did not create, a changed runner group or organisation policy, a failed driver check, reconcile or guard check, a sink that stopped, or an alert that has waited over an hour for a sink. Pools need at least one sink; [`hydra doctor`](#doctor) fails without one. The `alerts` section of `config.json` names the sinks, and [`hydra alerts set`](#alerts) writes it:

```json
"alerts": {
  "discord": { "webhookFile": "/home/ci/.hydra/credentials/discord-webhook" },
  "command": { "argv": ["/usr/local/bin/notify", "--from", "hydra"] }
}
```

| Setting | Meaning |
| --- | --- |
| `discord.webhookFile` | Absolute path of a file holding a Discord webhook URL, `https://discord.com/api/webhooks/<id>/<token>` |
| `discord.botTokenFile` and `discord.channelId` | Absolute path of a file holding a Discord bot token, and the id of the channel the bot posts to, as a string of digits. They replace `webhookFile` |
| `command.argv` | A program and its arguments, 1 to 32 strings without control characters, the first an absolute path |

The section must name at least one sink and nothing else. With both sinks, every alert goes to both.

### Discord

The webhook or bot token file holds one line and is a secret: it must be a regular file, not a link, owned by the user running Hydra, with mode `0600`. Hydra reads it for each message and never prints, logs or puts its content in an error. Webhook messages go to the webhook's execute URL with `?wait=true`; bot messages go to `POST /channels/<id>/messages` with the token in the `Authorization` header. Every message sets `allowed_mentions` to `{"parse": []}`, so no alert can ping anyone, and puts the text in a code block, so nothing in it renders as a link or markup.

Discord's API root is `https://discord.com/api/v10`. `HYDRA_DISCORD_API_URL` replaces it, for example with a proxy; Hydra sends the webhook token or the bot token there. It refuses a root with credentials, a query or a fragment, and a plain `http` root unless the host is `127.0.0.1` or `[::1]`.

### Command

Hydra runs the command directly, without a shell, with the alert on standard input and only `PATH` (`/usr/bin:/bin:/usr/sbin:/sbin`) and `HOME` in its environment. Exit code 0 means delivered. Any other exit code, or a command still running after 30 seconds, which Hydra then kills, counts as a failed delivery to retry.

### Text

An alert is plain text of at most 1,500 characters in a fixed format: the reason code and what it means, the fleet, pool and slot, a repository name when GitHub named one, Hydra's own detail, how many times it happened since when, and the time:

```
[hydra] slot-quarantined: a slot was quarantined
fleet acme · pool linux · slot acme-linux-0007
detail the guest outlived its job
count 3 since 2026-01-01T11:47:00Z
time 2026-01-01T12:00:00Z
```

Names keep letters, digits, `.`, `_` and `-`; a repository name that is not `<owner>/<repo>` in those characters is not shown. No other text from GitHub reaches an alert.

### Rate limits

- **Per reason:** one message per pool and reason in 15 minutes. Repeats in that time are counted, and the count goes out when the 15 minutes end, or with the next alert of that pool and reason.
- **Per sink:** at most 10 messages per sink in a 10-minute window, which starts with the sink's first message after the last window ended. Alerts beyond that wait for the window to end and then go out together as one digest, which names each reason and pool with its count.
- **Discord's limits:** when Discord reports no requests left in its bucket (`X-RateLimit-Remaining: 0`), Hydra waits `X-RateLimit-Reset-After` before the next request. A 429 waits for its `retry_after` and tries again, up to three attempts; a wait longer than 30 seconds goes back to the queue. A 401, 403 or 404 stops the sink at once, because Discord counts refused requests against a limit of its own and a deleted webhook stays deleted; the other sink hears about it. A stopped sink stays stopped until its settings or its secret file change.

### Delivery

Hydra keeps alerts in `alerts/` of the [Hydra home](#hydra-home) until a sink takes them, so they survive a restart. A failed delivery is retried after 30 seconds, then after twice as long each time, up to 30 minutes apart. While a failed alert waits for its retry, the other alerts for that sink wait too. Alerts are never dropped: once 100 wait for one sink, they are folded into one digest, which keeps the wait of the alerts in it. An alert that has waited over an hour is reported through the other sink and by `hydra doctor`. Alerts left for a sink removed from `config.json` stay in the queue, unreported, until that sink is set again.

## GitHub credentials

Hydra calls the GitHub REST API to read the latest runner release, to mint the short-lived registration and removal tokens that `config.sh` needs, to list and delete runner registrations for `legacy status --github`, `legacy reconcile` and the [retirement steps](#retiring-a-0x-fleet), to list, create and fill the runner group `legacy drain` uses, to read the runner groups, repositories and fork pull request policy [`hydra guard`](#guard) watches, and to read the queued jobs of `poll` pools. The optional `credentials` section of `config.json` chooses how it authenticates:

| Mode | Token | Access needed for repository runners | Access needed for organisation runners |
| --- | --- | --- | --- |
| `gh` (default) | the operator's gh login, from `gh auth token --hostname github.com` | admin access to the repository | the `admin:org` scope |
| `app` | an installation token of a GitHub App | the Administration repository permission (read and write) | the Self-hosted runners organisation permission (read and write) |

```json
"credentials": {
  "mode": "app",
  "appId": 123456,
  "installationId": 7654321,
  "privateKeyPath": "/home/ci/.hydra/app.pem"
}
```

`appId` and `installationId` are positive integers and `privateKeyPath` is an absolute path. In `app` mode Hydra reads the private key only when it needs a token. It signs a JWT with it (RS256, valid for nine minutes), exchanges the JWT for an installation token and keeps that token in memory, minting a new one five minutes before it expires. In `gh` mode it asks `gh` once per command and keeps the answer in memory. Every profile a command touches shares those credentials. Hydra never writes a token to disk, to its config or to its output. An installation token GitHub refuses to mint, or an empty token, stops the command with a hint to check the App's id, installation id and key. It refuses a key that is not a regular file owned by the user running Hydra, or that its group or others can read or write (`chmod 600` fixes that).

API errors name the operation, the method, the path, the status and GitHub's message, with any token removed. Hydra retries server errors and network failures three times in all on requests that are safe to repeat, waiting 0.5 s and then 1 s. It waits out a rate limit of up to a minute and otherwise stops with the time the limit resets. It does not follow redirects, and it follows only next-page links beneath the API root.

`HYDRA_GITHUB_API_URL` replaces the API root, `https://api.github.com` by default, for example with a proxy. Hydra sends its tokens there. It refuses a root with credentials, a query or a fragment, and a plain `http` root unless the host is `127.0.0.1` or `[::1]`. In `gh` mode the token still comes from the `github.com` login, so point the variable only at a proxy you trust with it. Hydra checks the variable when it first calls GitHub, so commands that only touch local runners and files still run with a root it refuses, and `hydra doctor` prints the root in use or the reason it refuses it.

### Tokens and config.sh

Hydra hands the registration or removal token to `config.sh` in the `ACTIONS_RUNNER_INPUT_TOKEN` environment variable instead of `--token`, so the token never appears on a command line, which other users on the host can usually read with `ps`. The runner reads the variable and removes it from its own environment. While `config.sh` runs, its environment stays readable by the same user and by root (`ps -E` on macOS, `/proc/<pid>/environ` on Linux). A registration token expires after an hour.

## Job hooks

Hydra installs its own scripts as the runner's [job hooks](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/run-scripts). The runner runs the job-started hook as a "Set up runner" step at the start of every job and the job-completed hook as a "Complete runner" step at the end, and fails the job when a hook exits non-zero. `hydra legacy create` writes the scripts into `<runner>/hydra-hooks/` after registration, `hydra legacy update` rewrites them from the profile, and both point the runner's `.env` at them (`ACTIONS_RUNNER_HOOK_JOB_STARTED` and `ACTIONS_RUNNER_HOOK_JOB_COMPLETED`). New profiles get the `jobHooks` section from `hydra legacy init`, with both hooks on. Profiles without the section use the defaults below: the DNS wait is on and workspace cleanup stays off until you enable it.

While a hook is enabled Hydra owns its `.env` key and replaces any other value; the other `.env` lines are left alone. Disabling a hook removes Hydra's line and turns its script into a no-op, so runners that are still running keep finding it until they restart. Script changes apply from the next job; `.env` changes apply when the runner restarts.

### DNS wait

`jobHooks.dns` makes every job wait for DNS before it starts. The script looks up each host with `dscacheutil -q host -a name` (`getent hosts` where `dscacheutil` does not exist) and retries the unresolved ones every second. If it had to wait, it prints `::warning::DNS recovered after N s`. If the hosts do not all resolve within `timeoutSeconds`, it prints an `::error::` annotation naming them and exits 1, which fails the job before checkout. When neither lookup command exists it prints a warning and lets the job run.

| Setting | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Install the DNS wait hook |
| `hosts` | `github.com`, `api.github.com`, `objects.githubusercontent.com`, `pipelines.actions.githubusercontent.com` | Hosts that must all resolve |
| `timeoutSeconds` | `120` | Seconds to wait before failing the job |

The runner downloads a job's actions before it runs the job-started hook, so an outage at that moment still fails "Set up job"; the hook protects checkout and every step after it. The timeout is checked between lookup rounds, so a lookup that hangs can extend the wait.

### Workspace cleanup

`jobHooks.workspaceCleanup` removes what a job left in its runner's `_work` directory once the job has finished, whatever its result:

- the job's pipeline directory (`$RUNNER_WORKSPACE`, normally `_work/<repo>`), which holds its checkouts; the runner recreates it for the next job;
- the contents of `_work/_temp`, except the runner's own `_runner_file_commands` and `_github_workflow` files, which it still reads after the hook (the runner also empties `_temp` itself once the job ends);
- the contents of `_work/_tool` only when `keepToolCache` is `false`.

It keeps the runner's own state (`_actions`, `_PipelineMapping`, `_diag`, registration files and these hooks), the tool cache by default, and checkouts that earlier jobs left before the hook was installed; clear those once with `hydra legacy cleanup --work` while the runners are stopped.

The script resolves every path physically and acts only on directories strictly inside its own runner's `_work`. It refuses, with a warning, a workspace that is unset, relative, a symlink leading out of `_work`, inside another runner, `_work` itself or one of the runner's `_` directories, and it refuses a `_work` or `_temp` that is itself a symlink. It never follows symlinks while deleting. It always exits 0, so a cleanup problem never fails a finished job; anything it could not remove is reported as a `::warning::` annotation.

| Setting | Default | Meaning |
| --- | --- | --- |
| `enabled` | `false`; `true` in profiles created by `hydra legacy init` | Install the cleanup hook |
| `keepToolCache` | `true` | Keep `_work/_tool` between jobs |

#### Residual risk

Hydra runners are plain processes that share one OS user, with no VM or container between jobs. The cleanup hook only resets the job's `_work` directories. A job can still leave processes running, change files elsewhere in the user's home directory (caches, Git and SSH configuration, keychains, `/tmp`), read or alter the other runners' directories, including their registration credentials, and affect the jobs that follow. Treat every runner on a host as one trust domain: restrict the runner group to private repositories you trust, do not run workflows from forks on it, and use [pools](pools.md), which give each job a fresh VM, for anything less trusted.

## Slot drivers

A slot driver runs one job in a guest that it creates for that job and destroys afterwards. Every driver offers the same operations: report its capabilities, check the host, report the capacity it has left, create and start a guest, hand the guest its just-in-time runner configuration over standard input, read the runner's diagnostics (never for pools that hold secrets), report a guest's state, destroy it, verify that the guest, its storage and its network are gone, list its own guests and report its health.

| Driver | Host | Guests | Boundary | Docker | Other architectures | Pools with secrets |
| --- | --- | --- | --- | --- | --- | --- |
| `apple-container` | macOS 26 or later on Apple silicon | Linux | a VM per guest | yes | through Rosetta | yes |
| `tart` | macOS 13 or later on Apple silicon | macOS, Linux | a VM per guest, with a desktop session; at most two macOS guests per host | yes | through Rosetta | yes |
| `firecracker` | Linux on arm64 or x86_64, with a usable `/dev/kvm` and cgroup v2 | Linux | a microVM per guest | yes | through QEMU | yes |
| `podman-gvisor` | Linux on arm64 or x86_64; without cgroup v2 it cannot enforce CPU and memory limits | Linux | a user-space kernel, not a VM | limited: no iptables, no binfmt emulation | no | only when weaker isolation is allowed |
| `native` | macOS 13 or later on Apple silicon | macOS | a dedicated host user | no | through Rosetta | never |

Every driver filters its guests' network on the host side.

`auto` picks a driver from the host's operating system, the guest's operating system and what the job needs (Docker, other architectures, a desktop session, secrets). It takes the first driver in this order that runs on the host and meets those needs:

| Host | Guest | Order |
| --- | --- | --- |
| macOS | Linux | `apple-container`, then `tart` |
| macOS | macOS | `tart` |
| Linux | Linux | `firecracker`, then `podman-gvisor` |
| Linux | macOS | none: macOS guests run only on Apple hardware |

`auto` never picks `native`; it has to be named. A named driver is refused when it runs on another host operating system or lacks what the job needs. A driver whose host check fails is unavailable, and Hydra never replaces it with another driver on its own.

This version of Hydra includes the `apple-container` and `tart` drivers; `hydra driver list` marks the others as not in this version. [What each driver guarantees](pools.md#what-each-driver-guarantees) compares their kernel, network, file and service boundaries.

### Apple container

The `apple-container` driver runs each Linux job in its own Apple container VM, from the [Linux runner image](#linux-runner-image). It runs the `container` command found on `PATH` as the fleet's user, and its host check, beyond macOS 26 or later on Apple silicon, requires:

- `container system version` to report the pinned version, 1.7.1, for the command (`tool-version`, or `tool-missing` when it cannot run);
- the container services to answer for this user (`services`) at the same version (`services-version`).

Every guest gets a network of its own from a persistent pool. The fleet's network range, an IPv4 block inside 10.0.0.0/8, 172.16.0.0/12 or 192.168.0.0/16, is split into subnets of one prefix length from /16 to /28, at most 256 of them, named `hydra-<fleet>-net-1`, `hydra-<fleet>-net-2` and so on. For example, `10.20.0.0/22` in /24 subnets gives four networks, `10.20.0.0/24` to `10.20.3.0/24`. Hydra creates the missing ones with `container network create --subnet` and the fleet's label, never with `--internal`, and keeps them: it deletes no network. It reports, and never touches, a network of the pool whose subnet differs from the plan, a planned subnet that overlaps another container network, and a network with the fleet's prefix outside the plan. Keep the range inside the fleet's `guestRange` in the [host budget](#host-budget-file), so the [pf anchor](#pf-anchor) covers its guests. A guest takes the first network that no container, Hydra's or another, is attached to and that no other guest has taken; when none is free, or `container list` does not show the networks of every container, no guest starts.

Each guest is created as:

```sh
container create --name hydra-<fleet>-<pool>-<id> --network hydra-<fleet>-net-<n> \
  --cpus <cpus> --memory <memoryMiB>M --dns 1.1.1.1 \
  --label org.r5nlabs.hydra.fleet=<fleet> --label org.r5nlabs.hydra.pool=<pool> \
  --label org.r5nlabs.hydra.secret-bearing=<true|false> \
  --cap-drop ALL --cap-add SETGID --cap-add SETUID --tmpfs /run/hydra \
  <image>@sha256:<digest> /opt/hydra-guest/init
```

- The image must be pinned by its `sha256` digest, and the guest's name must carry the fleet's prefix.
- The guest's DNS servers, `1.1.1.1` unless the fleet names others, must be public IPv4 addresses: Hydra refuses private, shared (`100.64.0.0/10`), loopback, link-local, documentation, multicast and reserved addresses.
- `SETGID` and `SETUID` let `init` switch to the runner's user; the job runs without capabilities. A pool with `docker` instead adds the fixed list Docker Engine needs: `AUDIT_WRITE`, `CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `FSETID`, `KILL`, `MKNOD`, `NET_ADMIN`, `NET_BIND_SERVICE`, `NET_RAW`, `SETFCAP`, `SETGID`, `SETPCAP`, `SETUID`, `SYS_ADMIN`, `SYS_CHROOT` and `SYS_PTRACE`. Only a pool with `foreignArch` gets `--rosetta`.
- No command Hydra runs carries a volume, mount, published port or socket, SSH agent forwarding or nested virtualisation, nor the runner configuration. After create Hydra reads the guest's configuration back, and deletes and refuses a guest that mounts anything besides its `/run/hydra` RAM disk, publishes a port or socket, forwards the SSH agent, has nested virtualisation or sits on any network besides its own. A guest whose configuration does not show all of these fields is refused the same way.
- Apple container has no per-guest disk limit, so `diskGiB` is not passed to it.

The driver then starts the guest and waits up to five minutes for `/opt/hydra-guest/ready` to succeed through `container exec`, failing early when the guest stops. It hands over the runner configuration with `container exec --interactive <guest> /opt/hydra-guest/accept` on standard input and waits up to a minute for `Runner.Listener` to run. A guest's state comes from `container list --all` and, while it runs, from the process names in its `/proc`: `Runner.Listener` means the runner is alive and `Runner.Worker` that it is busy. Apple container does not report a stopped guest's exit status, so a guest that stopped after it started reads as exited with code -1. The runner's console output, from `container logs` with control characters removed and only its tail up to the requested size kept, is read only for guests labelled as not secret-bearing. Destroy stops the guest, giving it 30 seconds before `SIGKILL`, and deletes it; the guest is gone once `container list --all` no longer shows it, and its network goes back to the pool once nothing is attached to it.

Every `container` command runs under a hard time limit: 10 minutes for create, which may unpack the image, 2 minutes for stop and a minute for anything else. On expiry Hydra kills only that command's own process. Of each command's output Hydra keeps at most the last 4 MiB. After three time-outs in a row the driver starts no new guests and reports itself `unresponsive`; running guests keep their jobs, and a host check that finds the command answering lifts the stop.

### Tart

The `tart` driver runs each macOS job, and Linux jobs where Apple container cannot, in its own [Tart](https://github.com/openai/tart) VM, cloned from a promoted [golden](#tart-goldens). It runs the `tart` command found on `PATH` as the fleet's user, with `TART_NO_AUTO_PRUNE=1` and the store in `TART_HOME` (default `~/.tart`), and its host check, beyond macOS 13 or later on Apple silicon, requires:

- `tart --version` to report the pinned version, 2.42.0 (`tool-version`, or `tool-missing` when it cannot run);
- `softnet` on `PATH`, owned by root and setuid (`softnet-setuid`), writable by nobody else (`softnet-writable`), and runnable only by its group (`softnet-open`, a warning), so Tart filters guest traffic without `sudo`;
- the store to be a directory that the fleet's user owns and nobody else can write (`store`).

Each guest is a clone of the golden, sized and started detached:

```sh
tart clone <golden> hydra-<fleet>-<pool>-<id>
tart set hydra-<fleet>-<pool>-<id> --cpu <cpus> --memory <memoryMiB> --disk-size <diskGiB>
tart run --no-graphics --no-audio --net-softnet --net-softnet-block=<blocks> hydra-<fleet>-<pool>-<id>
```

- The golden must be a promoted golden of the pool's guest, for secret-bearing pools its secret-bearing variant and for other pools the general one, and must be in the store. Before it clones a golden for the first time after it starts, `serve` hashes the golden's disk and configuration again, and repeats that before a clone once the last check is a day old, or an hour for a secret-bearing golden, which must also still be promoted. A golden whose hashes changed is refused until `serve` restarts.
- `<blocks>` is softnet's block list: `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.0.0.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, `224.0.0.0/4` and `240.0.0.0/4`, plus each IPv4 address of the host outside those ranges. Guests reach the internet but not the host, its networks or each other; the goldens turn IPv6 off and point DNS at public resolvers.
- No command Hydra runs carries a directory share, an extra disk, an exposed or allowed softnet port or range, a bridged or host network, a VNC server, a serial console path, nested virtualisation, `--suspendable` or `tart suspend`, nor the runner configuration. A Linux guest of a pool with `foreignArch` gets `--rosetta`.
- At most two macOS VMs run per host. The host daemon holds the cap across fleets; the driver also refuses to start a third macOS guest from its own store, and treats Virtualization.framework's VM limit error as the host's refusal: the slot returns its lease and ends `verified`, not quarantined.

The driver waits up to five minutes for `/opt/hydra-guest/ready` to succeed through `tart exec`, failing early when the VM stops, hands over the runner configuration with `tart exec -i <guest> /opt/hydra-guest/accept` on standard input and waits up to a minute for `Runner.Listener` to run. A guest's state comes from the store and the `tart run` process the driver started, and while it runs from the guest's process names and the runner's exit code, which the guest writes to its RAM disk. Hydra lists guests from the store's `vms/` directory and never calls `tart list`. Only guests of pools without secrets give their newest `_diag/Runner_*.log`. Destroy stops the VM, giving it 30 seconds, kills its `tart run` process if it is still alive 10 seconds later, and deletes it; the guest is gone once its directory is out of the store and its `tart run` process has ended. Every `tart` command runs under a time limit: 10 minutes for a clone, 2 minutes for stop and a minute for anything else; after three time-outs in a row the driver starts no new guests until a host check finds `tart` answering.

### Tart goldens

A golden is a Tart VM that `hydra image build macos` or `tart-linux` clones from a digest-pinned base and provisions through `tart exec`, then stops and records. Goldens are named `golden-<macos|linux>-<general|secret>-<id>`, so no fleet's guests share their names. The build boots the clone behind the same softnet block list, refuses a macOS guest newer than the host, and provisions it as root with a script on standard input that:

- installs the GitHub Actions runner from a fixed HTTPS URL, checked against a recorded SHA-256, in `/opt/actions-runner`, with Hydra's job-started and job-completed hooks;
- installs Hydra's guest files, root-owned and read-only, in `/opt/hydra-guest`: `accept`, `ready`, `runner`, `ramdisks`, `canary`, `completed` and their `layout`;
- runs the runner as a launchd agent in the desktop session of the guest's user on macOS, and as a systemd service of the user `runner` (uid 1001) on Linux;
- mounts a RAM disk at `/var/run/hydra` at every boot, where `accept` stores the configuration for the runner to read and delete;
- for the secret-bearing variant also mounts RAM disks at the runner's home (2 GiB, filled from a copy taken at build) and at `_work/_temp` (4 GiB), and the job-completed hook fails a job that leaves a `.p8`, `.p12`, `.keychain-db`, `.mobileprovision` or `.jks` file outside them;
- turns IPv6, Remote Login and Spotlight off on macOS and points DNS at the fleet's resolvers.

The record holds the base, the runner version and the SHA-256 of the golden's disk and configuration. A failed build deletes the clone and records nothing.

## Slot life cycle

A slot is the guest that one job of a pool runs in. Whatever its driver, a slot goes through these phases:

| Phase | What is happening | Holds a host lease | Watchdog |
| --- | --- | --- | --- |
| `requested` | demand asked for a slot; nothing exists on the host | no | none |
| `waiting` | the host has no room; the job waits at GitHub and nothing exists on the host | no | none |
| `admitted` | the host granted a lease; nothing exists on the host yet | yes | none |
| `preparing` | the driver creates and starts the guest | yes | 10 minutes |
| `registering` | Hydra mints the just-in-time runner, hands it to the guest and waits for GitHub to report it online | yes | 2 minutes |
| `online` | the runner waits for its job | yes | none |
| `busy` | the runner runs its job | yes | the pool's `maxJobMinutes`, 120 by default |
| `finishing` | the runner has exited; Hydra copies its diagnostics | yes | 5 minutes |
| `destroying` | the driver destroys the guest and Hydra verifies that it is gone | yes | 5 minutes |
| `verified` | the guest is gone; the slot has ended | no | |
| `withdrawn` | demand went away before the slot reached the host; the slot has ended | no | |
| `quarantined` | the slot failed and has ended | only until its guest is verified gone | |

- A drain withdraws a slot that has not reached the host and destroys one that is preparing, registering or online. It never touches a busy or finishing slot, so a job always runs to its end.
- A failure or a watchdog timeout from `preparing` to `finishing`, or a failed job-started check, records the fault and sends the slot to `destroying`; once its guest is verified gone, the slot ends `quarantined` instead of `verified`. Two cases are not faults and end `verified`: a runner that GitHub does not report online within the watchdog is replaced, and a start that the host refuses for lack of resources returns its budget.
- A destroy or verification that fails or times out ends the slot `quarantined` and undestroyed. It keeps its lease, and so counts against the host's budget, until a later destroy verifies the guest gone.
- A slot takes its runner's online, busy or exited state only once it records the runner's id, so a registration can always be deleted by id.
- `verified`, `withdrawn` and `quarantined` are final: a slot that has ended never comes back.

### The slot ledger

The ledger, `ledger/slots.jsonl` in the [home](#hydra-home), records every change in a slot's life as one JSON line, written and flushed to disk before Hydra acts on the change. Lines are only ever appended. Replaying the file gives each slot's phase, its lease, its runner's id, its exit code and its fault, so a restart neither forgets a guest nor repeats a step. [`hydra serve`](#serve) writes it.

- A last line that a crash left unfinished is dropped when the ledger is opened. Any other line that is not JSON, holds an unknown change or field, or asks for a change that its slot cannot take stops Hydra with the line number.
- A change that the slot cannot take is refused and never written. A slot name is recorded once and is lowercase letters and digits in hyphen-separated words.
- The ledger refuses any value shaped like a secret: GitHub tokens, JSON web tokens and other base64-encoded JSON such as a just-in-time runner configuration, private keys, authorization headers, URLs with credentials, webhook URLs and long runs of letters and digits. The refusal names the field, never the value, and leaves out a slot or field name that is itself shaped like a secret.
- The directory is created `0700` and the file `0600`. Hydra refuses either when another user owns it or can write it, or when it is a symbolic link, and refuses to append when another process has changed or replaced the file since Hydra read it.
- Hydra destroys a guest only when the ledger records its slot as `destroying`, or as `quarantined` and not yet verified gone.

## Demand sources

Each pool's `demand` decides how it learns that jobs wait for it. [`hydra serve`](#serve) runs the demand sources, and [`hydra pool`](#pool) manages the scale sets they read. A demand source says how many slots the pool wants. The pool requests only those beyond its slots that the [slot ledger](#the-slot-ledger) holds between `requested` and `busy`, so handling the same news twice never requests a slot twice. For each slot the source mints one just-in-time runner, named after the slot, which runs one job and is gone.

`scaleset` pools read their [scale set](#pool), never create or delete it, and refuse to start when it is gone, carries labels other than the pool's or sits in another runner group than the one recorded. They open one message session and long-poll it, advertising how many jobs the pool can take at once: its slots between `requested` and `busy` plus the host daemon's current [offer](#offers), never more than its ceiling. Jobs beyond the capacity stay queued at GitHub and are not assigned to the scale set, so a capacity of 0 holds every job back. From each message they acquire the jobs offered to the scale set and take the assigned job count from its statistics, never from the jobs listed in it; the slots wanted are that count, capped by the capacity. A message is acknowledged only after it has been handled, so one handled when Hydra stopped is handled again.

- While another session holds the scale set, for example one left by a process that crashed, the source tries again every 30 seconds, alerts once after 5 minutes and then tries every 60 seconds.
- A failed poll closes the session and opens a new one after 30 seconds. Without a session the source wants no slots; the new session's statistics bring the assigned job count back.
- A message of a type Hydra does not know stops the source unacknowledged, marks it degraded and alerts.
- Stopping closes the session; the scale set stays.

A fleet asks the host daemon for the offers of all its `scaleset` pools every 10 seconds and after each change to its leases, sending each pool's class, priority, resources, ceiling and assigned job count; a fleet with more than 32 `scaleset` pools is refused before it asks, since the daemon makes offers to at most 32 pools of one fleet. Slots requested since the last answer count against that answer's offer until the next one, so no offer is advertised twice. While the daemon does not answer, every offer is 0: running slots finish, the pools take no new jobs, and after 2 minutes the fleet alerts once (`host-daemon-unreachable`).

`poll` pools count queued jobs every 20 seconds. A repository pool reads its own repository. An organisation pool reads the repositories its runner group admits: the selected ones for a group of selected repositories, the organisation's private and internal ones for a group of private repositories, and all of the organisation's repositories for a group open to all, leaving out archived repositories and, unless the group allows them, public ones; it reads the group and its repositories again every 5 minutes. In each repository it lists the workflow runs that are queued or in progress and their latest jobs, and keeps a queued job only when the pool's labels include every label it asks for. Each listing sends the entity tag of its last answer in `If-None-Match`, and a `304 Not Modified` reuses that answer; GitHub does not count such answers against its primary rate limit, so a quiet pool costs almost nothing. The slots wanted are the pool's busy slots plus its queued jobs, capped by its ceiling, so queued jobs stay visible while every slot is busy. A poll that fails counts no queued jobs, so the pool wants no new slot until a poll succeeds; a runner group that is missing, or that admits repositories in a way Hydra does not know, fails only its own pool. They mint runners through the REST API in the pool's runner group (`Default` for a repository pool) with its labels. Reading runs and jobs needs the Actions repository permission (read) for a GitHub App, or the `repo` scope for `gh`.

All `poll` pools of a fleet share one reading: each repository is read once a round however many pools admit it, and each queued job counts for one pool only. It goes to the pool with the highest `priority` among those whose labels it matches, whose runner group admits its repository and which take new jobs with room below their ceiling beside their busy slots, or to the highest-priority match when none has room; jobs only one pool can take are placed first. Pools that share the host's macOS VMs therefore never start two VMs for one job. Their slots wait for leases at the host daemon, which grants a VM that becomes free to the waiting request with the highest priority, whichever asked first (see [admission](#admission)), so a priority pool such as `release` takes the next free VM. Nothing running is pre-empted.

A mint that finds a runner of the slot's name, left by a crash between minting and recording it, removes that runner and mints again, but only when it belongs to the same scale set, or for `poll` carries the pool's labels, and is not running a job; otherwise the mint fails. The runner configuration travels only to the guest's standard input; it never appears in the ledger, a log or an error.

## Linux runner image

One OCI image serves every Linux driver; `hydra image build linux` builds it. Its inputs are pinned in Hydra's source, so a given version of Hydra always builds from the same inputs:

- the base is `ubuntu:24.04`, pinned by its index digest;
- the GitHub Actions runner, Bun and the Node.js LTS lines each come from a fixed HTTPS URL and are checked against a recorded SHA-256 before use; the runner's own `installdependencies.sh` adds its libraries;
- Node.js is unpacked into `/opt/hostedtoolcache`, where `actions/setup-node` finds it without a download;
- the Docker variant adds Docker Engine, containerd and buildx at pinned versions from Docker's signed apt repository, whose key file is checked against a recorded SHA-256;
- other system packages come from Ubuntu's signed archive.

The image has no `sudo` and no service manager. The runner lives in `/opt/actions-runner` and runs as the user `runner`, uid and gid 1001, with its home in `/home/runner`. Hydra's guest files are root-owned and read-only under `/opt/hydra-guest`:

| File | Runs as | What it does |
| --- | --- | --- |
| `init` | root, as the guest's first process | in the Docker variant starts `dockerd` and waits until it answers; reports ready; waits up to 15 minutes for the runner configuration; deletes it; starts `Runner.Listener run` as uid 1001 through `setpriv` with no inheritable capabilities and no new privileges, the configuration in `ACTIONS_RUNNER_INPUT_JITCONFIG`; passes `SIGTERM` on and exits with the runner's exit code |
| `accept` | root, through the driver's exec with standard input | reads exactly one line of base64 from standard input and stores it as a `0600` file in `/run/hydra`, which the driver mounts as a RAM disk; refuses it unless `init` is running and waiting, and refuses a second configuration, empty input, more than one line and anything that is not base64; prints nothing on success |
| `ready` | root, through the driver's exec | succeeds while `init` is running and waiting for a configuration |
| `canary.sh` | uid 1001, as the runner's job-started hook | fails the job when the configuration file still exists, when the guest has already started a job, when the workspace is not empty or when the home differs from the image's |

The configuration never appears on a command line, in a log or in an error: it travels on standard input, lives in a root-only file on the RAM disk until `init` reads it, and reaches the runner only through its environment. `init` needs the `SETUID` and `SETGID` capabilities to change user; the job itself runs without capabilities.

## Disk space

The host daemon measures free space on the volume `disk.path` of the [host budget](#host-budget-file) names, which should hold the fleet homes and the guests' storage, and gives it one of four states:

| Free space | State | What happens |
| --- | --- | --- |
| at least `warnGiB` (150) | `normal` | each fleet prunes once a day |
| below `warnGiB` | `warn` | each fleet [prunes](#prune) at once, then hourly while the state lasts |
| below `lowGiB` (100) | `low` | no new macOS VM starts; Linux and native guests get half the memory and vCPU budget |
| below `criticalGiB` (50) | `critical` | no new guest starts; running jobs finish |

`hydra host status` shows the state. `hydra serve` reads it every minute through its fleet's socket and raises `disk-pressure` each time it gets worse; while the daemon does not answer, the daily prune continues. A prune removes only what Hydra recorded: runner images other than the two newest of each kind and those `hydra serve` starts guests from, and slot logs older than 14 days.

## Host daemon

Every fleet asks one root service, `hydra host serve`, for a lease before it starts a guest, and returns the lease once the guest is verified gone. No lease, no guest: a job that does not fit waits in GitHub's queue rather than on the host. The daemon serves each fleet on its own socket, `<socketDir>/<fleet>.sock`, owned by the fleet's account and mode `0600` in a directory only root can write, so the socket a request arrives on is the fleet's identity. A fleet sees and releases only its own leases.

### Host budget file

The budget file belongs to root and must not be writable by its group or other users. Only `memoryMiB` and `fleets` are required:

```json
{
  "memoryMiB": 49152,
  "cpuCommitRatio": 2,
  "freeMemoryReserveMiB": 2048,
  "loadFactor": 1.25,
  "macosVmCap": 2,
  "disk": { "path": "/", "warnGiB": 150, "lowGiB": 100, "criticalGiB": 50 },
  "socketDir": "/var/run/hydra",
  "stateDir": "/var/db/hydra",
  "fleets": {
    "acme": {
      "account": "_acme",
      "weight": 3,
      "maxPriority": 100,
      "ceilings": { "linux": "none", "macos-vm": 2 },
      "guestRange": "10.64.0.0/18"
    },
    "beta": { "account": "_beta", "weight": 1, "maxPriority": 40, "ceilings": { "linux": 8 }, "guestRange": "10.80.0.0/20" }
  }
}
```

| Setting | Default | Meaning |
| --- | --- | --- |
| `memoryMiB` | required | The memory all guests may commit at once, after the host's own reserve |
| `cpuCommitRatio` | `2` | Guests may commit this many vCPU per logical core |
| `freeMemoryReserveMiB` | `2048` | Free and inactive memory that must remain after a new guest's memory |
| `loadFactor` | `1.25` | No guest starts while the 1-minute load average is at or above this many per core |
| `macosVmCap` | `2` | macOS VMs the whole host may run at once, at most 2 |
| `disk` | as above | The volume that holds the guests and its free-space thresholds in GiB, `warnGiB` above `lowGiB` above `criticalGiB` |
| `socketDir` | `/var/run/hydra` | Where the fleet sockets live |
| `stateDir` | `/var/db/hydra` | Where the lease file lives |
| `fleets.<id>.account` | required | The user the fleet runs as, which owns its socket; it must not be root, and no two fleets share one or its user id |
| `fleets.<id>.ceilings` | required | The most guests of each class the fleet may hold at once, a positive whole number or `none`; a class left out cannot be leased. `macos-vm` is the fleet's share of `macosVmCap` |
| `fleets.<id>.guestRange` | required with a `linux` ceiling | The IPv4 block, without host bits, inside 10.0.0.0/8, 172.16.0.0/12 or 192.168.0.0/16, that the fleet's Linux guest networks use; no two fleets' ranges overlap, and no host interface other than a guest bridge may have an address in one. The [pf anchor](#pf-anchor) keeps guests in these ranges off the host |
| `fleets.<id>.weight` | `1` | The fleet's share when fleets wait at the same priority, from 1 to 100 |
| `fleets.<id>.maxPriority` | `100` | The highest priority the fleet's requests get, whatever they ask for |

Fleet ids follow the rules of `fleet.id` in `config.json`. Every pool leases one class: `macos-vm` for macOS guests in VMs (`tart`, or `auto` for macOS), `native` for the `native` driver, and `linux` for every other guest.

### Admission

A lease request names its pool, slot, class, priority, vCPU, memory and disk. The daemon refuses it at once when the fleet may not lease the class or when one guest needs more memory or vCPU than the whole budget. Otherwise the request waits until all of these hold:

- the disk is not `critical` (below `criticalGiB`), and for a macOS VM not `low` (below `lowGiB`); while it is `low`, Linux and native guests get half the memory and vCPU budget;
- the fleet holds fewer guests of the class than its ceiling, and a macOS VM keeps the host within `macosVmCap`;
- committed memory and vCPU plus the request fit the budget;
- the kernel reports normal memory pressure;
- free and inactive memory, less `freeMemoryReserveMiB` and the memory of guests granted in the last minute, covers the request;
- the 1-minute load average is below `loadFactor` per core;
- the guest's disk would leave free space at or above `criticalGiB`;
- for a `linux` guest on macOS, the [pf anchor](#pf-anchor) holds.

Waiting requests are served by priority, highest first; at the same priority the fleet with the fewest leases at that priority per unit of weight goes first, and each fleet's own requests go in arrival order. A request that waits for memory, vCPU, the live state or disk space holds back every request behind it, so large and high-priority guests are not starved by small ones; a request held only by its own fleet's ceiling, the macOS VM cap or the disk state of its class does not. Nothing is pre-empted. The daemon checks again whenever a lease changes and every 10 seconds.

### Offers

A `scaleset` pool takes jobs only as fast as the host can start guests for them. It advertises its live slots plus the daemon's offer, so jobs beyond the host's headroom stay in GitHub's queue, where they wait up to 24 hours, rather than being assigned to a pool that cannot start them. A fleet's `offer` request lists its scale-set pools with their class, priority, resources, ceiling and the jobs assigned to each; the daemon answers with each pool's offer, the number of further leases of the pool's shape it could grant at once.

- A pool is active when jobs were assigned to it in the last 10 minutes and, within the last 60 seconds, it requested a lease, reported more assigned jobs than before or was first listed. The active pools of every fleet share the headroom: the daemon runs [admission](#admission) on the current leases and waiting requests followed by an endless queue of requests from each active pool, so waiting requests, priorities, weighted fair share between fleets and, within a fleet, the pools in turn split it exactly as they would split real requests. A waiting request held by memory, vCPU, the live state or disk space therefore holds every offer at 0.
- An offer never exceeds the pool's ceiling less the leases and requests it holds, the fleet's ceiling for the class, or 64.
- A pool that is not active, or whose share is 0, is offered one slot when one lease of its shape could be granted at once. These slots may overlap the shares, by at most one per pool, so a pool without recent jobs still sees the next one: a scale set that advertises no capacity is assigned no jobs at all.
- An offer unused for 60 seconds goes back to the other pools: the pool keeps only its one slot until it requests a lease or more jobs are assigned to it.
- A class the fleet may not lease, a guest larger than the whole budget, and `linux` pools while the [pf anchor](#pf-anchor) does not hold are offered nothing.

Offers reserve nothing: a lease request still waits for admission, so the daemon stays the only judge of what starts. Each request replaces the fleet's list, so a pool it no longer lists is forgotten.

### Leases and restarts

Each lease names its fleet, pool, slot, class, priority, resources and when it was granted. The daemon writes the lease file (`<stateDir>/leases.json`, mode `0600`) before it answers a grant, and before it answers a release, so the file never holds fewer leases than the fleets do. After a restart it loads the file and admits new guests only within what those leases leave. A fleet then reports the slots it holds: the daemon adopts each slot it has no lease for, so that guest counts against the budget again, and names its leases the report left out; those end only when the fleet releases them, once it has verified the guest gone. A torn lease file stops the daemon from starting rather than letting it forget leases.

### pf anchor

On macOS the daemon keeps Linux guests off the host with a pf anchor, `com.apple/hydra`, under the `anchor "com.apple/*"` point that the system's `/etc/pf.conf` already evaluates; Hydra never edits `pf.conf` or the main ruleset. Rendered from the budget's guest ranges, with this host's addresses and, for example, one guest bridge:

```pf
table <hydra_guests> const { 10.64.0.0/18, 10.80.0.0/20 }
table <hydra_block4> const { 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.0.0.0/24, 192.168.0.0/16, 198.18.0.0/15, 224.0.0.0/4, 240.0.0.0/4 }
table <hydra_self> persist { 127.0.0.1, 192.0.2.10 }
block drop in quick inet from <hydra_guests> to <hydra_self>
block drop in quick inet from <hydra_guests> to <hydra_block4>
block drop in quick on bridge100 inet6 all
pass in quick inet proto tcp from <hydra_guests> to any flags S/SA keep state
pass in quick inet proto udp from <hydra_guests> to any keep state
pass in quick inet proto icmp from <hydra_guests> to any keep state
```

- Every IPv4 rule matches only packets from a guest range, so no other traffic on the host is touched.
- A guest reaches public addresses only: not the host's own addresses, loopback, private networks (the LAN and every guest network included), shared address space (`100.64.0.0/10`), link-local addresses (cloud metadata included), multicast or reserved ranges. Give guests public DNS servers.
- `<hydra_self>` lists the host's IPv4 addresses at render time.
- Guests get no IPv6 past their bridge: a bridge interface whose IPv4 address lies in a guest range blocks all IPv6 that arrives on it.

At start the daemon takes a pf enable reference with `pfctl -E`, records its token in `<stateDir>/pf-reference.json` (mode `0600`) and releases the token an earlier run recorded only once it holds the new one. It never releases its own reference, not even when it stops, so pf stays enabled for the guests it protects; the reference also keeps Apple container's network set-up from waiting for pf. It writes the rendered anchor to `<stateDir>/pf-anchor.conf` (mode `0600`), loads it with `pfctl -a com.apple/hydra -f` and reads it back with `-s rules` and `-T show` for each table.

Every 60 seconds it checks again:

- pf disabled (someone ran `pfctl -d`): it takes a new reference and reports it;
- the main ruleset without the `com.apple/*` anchor point: the anchor does not hold, and the daemon reports it rather than editing the ruleset;
- the loaded anchor differs from what it read back after its own load: it records the differences as the last change outside the daemon and loads the anchor again;
- the rendered anchor changed, because a guest bridge appeared or the host's addresses changed: it loads the new one;
- an interface other than a guest bridge has an address in a guest range: it loads nothing, because the anchor would cut the host off from that network, and the anchor does not hold.

A read-back that differs from the rendered text is reported, but not reloaded each time. Every `pfctl` call runs under a 15-second limit and on expiry only that process is killed. `pfctl` is only ever pointed at `com.apple/hydra` and its own tables, and the token is left out of every message. While the anchor does not hold, because pf could not be enabled, the anchor point is missing, a guest range holds a host address, the anchor reads back differently from the rendered text or `pfctl` failed, the daemon admits no new `linux` guest; running guests keep their leases, and other classes are admitted as before. On other systems the daemon loads no anchor and `net.status` answers `off`.

### Protocol

Requests and answers are JSON objects, one per line, with a numeric `id` that the answer repeats. Operations:

| `op` | Fields | Answer |
| --- | --- | --- |
| `lease` | `pool`, `slot`, `class`, `priority`, `cpus`, `memoryMiB`, `diskGiB` | `lease` once granted; asking again for a leased slot returns its lease |
| `release` | `slot` | `released`, or `withdrawn` when the slot was still waiting, whose `lease` request then fails with code `withdrawn` |
| `report` | `slots`, a list of lease requests | `adopted` and `unlisted` slot names |
| `offer` | `pools`, at most 32, each with `pool`, `class`, `priority`, `cpus`, `memoryMiB`, `diskGiB`, `ceiling` and `assigned` | `offers`, each pool's `offer` and whether it is `active` |
| `status` | | `status`, as `hydra host status --json` prints it |
| `net.status` | | `net`, the [pf anchor](#pf-anchor)'s state as `hydra net verify --json` prints it, from a check made now or within the last 5 seconds |

A failed request answers `{"ok": false, "error": {"code", "message"}}` with code `invalid`, `refused`, `conflict` (the slot holds a lease with other resources, or already waits), `busy` (1024 requests of the fleet already wait), `withdrawn` or `unavailable` (the lease file could not be written, or the live state could not be read for an offer). A line longer than 64 KiB is answered with `invalid` and closes its connection; nothing after it is read. Each socket takes at most 64 connections at once. Closing the connection withdraws its waiting requests; granted leases stay.

## Host toolchain

Everything Hydra runs on a macOS host comes from pinned artefacts in paths only root can write, so no account a job or an operator uses can change what the root host daemon or a fleet executes.

| Path | Holds |
| --- | --- |
| `/opt/hydra/bin/hydra` | the wrapper the operator runs as a fleet's account |
| `/opt/hydra/bin/bun` | the pinned Bun |
| `/opt/hydra/lib/hydra/<version>/` | the npm package of that Hydra version; its single bundled `dist/cli.js` needs no other package |
| `/opt/hydra/tart.app`, `/opt/hydra/bin/tart` | Tart, and a link to its executable |
| `/opt/hydra/bin/softnet` | softnet, setuid root, mode `4750`, group of the fleet that runs macOS VMs |
| `/opt/hydra/etc/toolchain.sha256` | the SHA-256 of every installed file, in `shasum` format |
| `/usr/local/bin/container` and the rest of its package | Apple container, from its signed installer package |

The wrapper refuses root, reads the calling account's home from its directory entry, changes to `/` and runs `/opt/hydra/bin/bun --no-env-file --no-install` on that version's `dist/cli.js` with only `PATH`, `HOME`, `HYDRA_HOME=<home>/.hydra`, `TART_NO_AUTO_PRUNE=1` and `TERM` in its environment, so no `.env` file, `bunfig.toml` or package installation can change what runs. Give an operator access through `sudoers` with one rule that lets them run `/opt/hydra/bin/hydra` as the fleet's account.

`PATH` is `/opt/hydra/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin` for the wrapper and both services; no Homebrew, Docker CLI or `gh` is on it.

### Services

The property lists `hydra service print` renders:

| Key | Host daemon (`org.r5nlabs.hydra.host`) | Fleet (`org.r5nlabs.hydra.fleet.<fleet id>`) |
| --- | --- | --- |
| `UserName` | absent: the daemon runs as root | the fleet's account |
| `ProgramArguments` | `/opt/hydra/bin/bun --no-env-file --no-install /opt/hydra/lib/hydra/<version>/dist/cli.js host serve`, plus `--budget` | the same with `serve`, plus `--socket` |
| `EnvironmentVariables` | `PATH`, `HOME=/var/root` | `PATH`, `HOME`, `HYDRA_HOME`, `TART_NO_AUTO_PRUNE=1` |
| `WorkingDirectory` | `/` | `/` |
| `Umask` | `022`, so fleets can reach the socket directory | `077` |
| `RunAtLoad`, `KeepAlive` | true | true |
| `ThrottleInterval` | 30 s | 30 s |
| `ExitTimeOut` | 30 s | 60 s |
| `AbandonProcessGroup` | false | true: guests keep running when `hydra serve` restarts |
| `StandardOutPath`, `StandardErrorPath` | `/var/log/hydra-host.log` | `serve.log` in the Hydra home |

The paths name the Hydra version, so an upgrade installs the new version beside the old one, then prints and installs both property lists again. launchd starts both daemons at boot, before anyone logs in.

## How it works

Runner binaries are downloaded once per version into `shared/github/<version>` in the home. Each runner directory under the profile's `directory`, `runners/<id>` in the home for new profiles, gets hardlinks for `bin`, a symlink for `externals`, and its own copies of the shell scripts, so ten runners cost roughly one copy of the runner distribution on disk. Start/stop is plain process management: a detached `bash run.sh` plus a pid file per runner.

Hydra disables the runner's automatic updater when registering it; use `hydra legacy update` to update the shared binaries. Failed downloads are discarded, and completed registrations and removals are saved as each runner finishes, so a later failure in the batch can be retried. Failed deregistrations preserve the runner's files and record. A failed download, extraction, registration or deregistration names the step, the runner and its URL and shows the last lines of the tool's output, with tokens removed.

Each command that changes runner records takes a lock (`.config.lock` in the home), reads `config.json` again and changes only those records, so two Hydra commands running at once do not lose each other's runners. A lock older than a minute counts as abandoned. Runner commands also check that a record's directory is still inside its profile's `directory` and refuse a runner whose directory moved, rather than acting on a different path.
