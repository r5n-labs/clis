# Clean up only the run's own worktrees and stale locks

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
Three places where the run queue cleans up after itself reach further than they should, or not far enough.

**`git worktree prune` (worktree.ts:123).** `removeWorktree` runs `taskGit(root, ["worktree", "prune"])` whenever the task worktree's directory does not exist. Prune drops the registration of every worktree whose directory is missing, not only the task's. In a scratch repository I moved a person's linked worktree to simulate an unmounted volume, ran prune, and lost its administrative directory, staged index included. Moved back, `git -C user-wt status` failed with "not a git repository".

The opposite gap exists too:
- `recovery.ts` `recoverLease` only calls `removeLease` when a lease's worktree directory is gone.
- The registration stays. The next `git worktree add` at the same path fails with `'<path>' is a missing but already registered worktree; use 'add -f' to override, or 'prune' or 'remove' to clear`, which I verified with git 2.54.
- So a person who deletes a task worktree's directory leaves a task that is `skipped` on every run.

Removing the registration is right only when the directory was really deleted. When `run.worktrees` points at a volume that is not mounted, every lease's directory is missing at once. Removing their registrations would let `startNew` delete a task branch that is still at its fork and create a new worktree at the same path on the root file system, while the agent's uncommitted work sits on the unmounted volume and is shadowed when it comes back.

**Host names in lock liveness (lock.ts:105).** `lockLives` treats every lock whose `host` differs from `hostname()` as alive. macOS renames hosts on network conflicts ("MacBook-Pro-2"), and a person can rename one at any time. After a crash, this machine's own stale lock then looks like another machine's run:
- `ari run --all` refuses with `RunInProgress` until a person deletes `lock.json`;
- `--watch` retries that refusal for ever;
- `doctor/run-state.ts` makes the same comparison.

The host comparison is also the only guard against two supervisors that share a git directory over a network file system or a bind mount, so any replacement must never treat two different process tables as one.

**Submodules.**
- `git worktree remove` without `--force` refuses a worktree whose submodules were initialised: "working trees containing submodules cannot be moved or removed". Git checks for a `modules` directory in the worktree's git directory, or a populated gitlink.
- A `run.setup` with `git submodule update --init` therefore leaves every integrated task's worktree in `kept` with git's bare message.
- ari must never pass `--force` to a task worktree. I checked that `git submodule deinit --all` alone does not help, because the `modules` directory stays.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**Package rules** (`packages/ariadne/AGENTS.md`):
- Task worktrees are never removed with `--force`.
- Every git call in a task worktree goes through `taskGit`.
- Ownership that outlives a crash is a lease or lock file with a pid and a start token.

**Existing code.**
- `removeWorktree` returns `Removal { removed, reason }` to:
  - `integrate.ts` `cleanUp`;
  - `drive.ts` `discard`;
  - `recovery.ts` `removeCreating`;
  - the restart of a skipped lease added by the first task of this area.
- `repo.ts` `worktreeRoots` parses `git worktree list --porcelain -z` but drops prunable entries. A registration check needs those entries too.
- The recovery context carries the worktrees `location`.
- `location.ts` refuses a location outside the checkout under the temporary directory, so a test simulates an unmounted location with an ignored directory inside the checkout that it moves away.
- Git messages are not localised by ari: there is no `LC_ALL`. So decisions must come from porcelain output or the file system, never from stderr text.
- The earlier tasks route every run-queue git call through `git`, which parks after a signal, and make `revision` and `ancestor` raise `RunGitFailed`.

**Run lock.**
- `RunLock` is `{ version, run, pid, host, start, root, branch, startedAt }`, read with a closed key list.
- `takeRunLock` writes `host: hostname()`.
- `refuseLiveLock` and `takeRunLock` share `lockLives`.
- `doctor/run-state.ts` `lockCheck` repeats the host comparison.
- `ownerAlive(pid, start)` asks the local process table, so it means something only for a lock written in the same process table.
- `process-identity.ts` already runs a short synchronous `ps` with `LC_ALL=C` for start tokens; that is the pattern for a short synchronous probe.

**Process-table identity.**
- Linux: `/proc/sys/kernel/random/boot_id` is a random id for each boot, and the target of `/proc/self/ns/pid` (`pid:[4026531836]`) names the pid namespace. Two processes with equal values share one process table. Containers with their own pid namespace differ, even when they share the host's `/etc/machine-id`; containers started with the host's pid namespace match, correctly.
- macOS: `sysctl -n kern.bootsessionuuid` is a random id for each boot (verified on Darwin 27), and macOS has no pid namespaces.
- A machine id (`/etc/machine-id`, `IOPlatformUUID`) proves the same hardware or image, not the same process table: cloned virtual machines and containers built from one image share it.

**Compatibility.** Records and configs written by ari 0.10 must still read (owner decision). A 0.10 lock has no `processSpace` key.

**Committed knowledge consulted:**
- `when-a-piece-of-work-is`: before a worktree goes, check that it is clean and nothing else depends on it. Targeted removal deletes exactly one registration, the missing-location rule removes nothing, and the submodule case is left to a person.
- `mutation-checks-of-git-or-release`: git-changing tests run only in throwaway fixtures. Every new test builds its repository with `mkdtempSync` and never touches a remote.
- `ari-covers-the-run-loop-task`: no daemon or database. The process-space identity is one more field in the existing lock file.
- `no-source-or-test-file-may`: the probe gets its own module.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
**Missing worktree directory.**
- **A.** Keep `prune`, but only when no other registration is prunable. That still races with a volume being unmounted between the check and the prune.
- **B.** `git worktree remove <path>`, which git 2.54 accepts for a missing directory and which touches only that registration. Call it only when `git worktree list --porcelain -z` names the path, and only while the worktrees location exists. It costs one extra list call per missing directory.
- **C.** Delete `.git/worktrees/<name>` by hand. That bypasses git and depends on the internal layout.

**Lock liveness.**
- **A.** A random per-user token under `~/.ari`. It breaks for home directories shared across machines over NFS, where two machines would look like one, which is unsafe.
- **B.** A hashed machine id that decides whenever both locks carry one. Containers and cloned virtual machines share machine ids but not process tables, so a live run would look dead to its neighbour and two supervisors would run. Unsafe.
- **C.** A hashed process-table identity (boot id and pid namespace), used only as positive proof: equal values mean the pid check is valid; anything else falls back to today's host-name rule. It costs one file read and one `readlink` on Linux, or one `sysctl` call on macOS, per process. A reboot changes the identity, so a lock from before a reboot under a renamed host still needs a person, as today.
- **D.** Ignore host names entirely. That is unsafe when the git directory sits on a shared file system.

**Submodules.**
- **A.** `deinit` the submodules ari's setup initialised and delete the worktree's `modules` directory. That can destroy submodule commits that exist only there.
- **B.** Explain the cause in `kept`, with an inspection command that also lists commits found only there and the forced removal for a person to run. It costs nothing at run time and never deletes data.

## Decision
<!--
The option you chose, and why it beats the others.
-->
I choose **B** for the missing directory, **C** for lock liveness and **B** for submodules. Each removes exactly what belongs to the run, or leaves the decision to a person; none parses localised git text; and none weakens the guard against two supervisors.

### Targeted removal
In `run-queue/worktree.ts`:
- `registeredWorktrees(root)` parses `git(root, ["worktree", "list", "--porcelain", "-z"])` into every `worktree` path, prunable ones included.
- `removeWorktree(root, worktree)` handles a missing directory like this:
  1. If no registered path equals `worktree`, compared as given and as `canonical(dirname) + basename`, it returns `{ removed: true }`.
  2. Otherwise it runs `git(root, ["worktree", "remove", worktree], [SUCCESS, FATAL])`. Success means removed; a failure returns git's last line as `reason`.
- The `prune` call is deleted.
- For an existing directory, nothing changes: no `--force`.

`recovery.ts` `recoverLease`'s missing-directory path:
1. If the worktrees location directory (`context.location.path`) does not exist, it removes nothing, writes the lease `skipped` with the reason `the worktree location <location> is missing; mount it, or remove the registration with 'git worktree remove <wt>' in <root>, then run 'ari run --all' again`, and keeps the worktree path with the same reason. That repeats on every run until the location is back.
2. Otherwise it calls `removeWorktree`. If removed, it drops the lease as before. If refused, it writes the lease `skipped` with the reason and keeps the path, with `git worktree remove <path>` as the person's command in the kept reason.

The earlier task's boundary and recovery guard cover both paths. `existingTaskBranch` in `startNew` then deletes a task branch that holds nothing beyond the integration branch, and `addWorktree` succeeds.

### Process-space identity
A new `src/services/process-space.ts` exports `processSpace(): string | null`, computed once per process:
- **Linux:** the trimmed content of `/proc/sys/kernel/random/boot_id` and `readlinkSync("/proc/self/ns/pid")`.
- **macOS:** `Bun.spawnSync(["/usr/sbin/sysctl", "-n", "kern.bootsessionuuid"], { env: { ...process.env, LC_ALL: "C" } })`, by its absolute path so that `PATH` cannot change the answer; macOS has no pid namespace.
- **Anything else, an empty value or any failure:** `null`.

The result is `sha256Hex(PROCESS_SPACE_PREFIX + boot + "\n" + namespace)` with `PROCESS_SPACE_PREFIX = "ari-run-lock\n"`. The raw values never leave the function.

In `run-queue/lock.ts`:
- `RunLock` gains `processSpace: string | null`, read with `readOptional` so that a missing key reads as `null`. `LOCK_KEYS` adds `processSpace`.
- `takeRunLock` writes `processSpace: processSpace()`.
- An exported `ownedHere(lock, here = { host: hostname(), processSpace: processSpace() })` returns `true` when both `processSpace` values are non-null and equal, and otherwise `lock.host === here.host`, exactly today's rule.
- `lockLives` becomes `!ownedHere(lock) || ownerAlive(...)`.
- `inProgress` picks its message with the same function, keeping today's wording: "on host <host>", "If no ari run is running on <host>, delete <lock>".

`doctor/run-state.ts` `lockCheck` uses `ownedHere`.

### Submodule reason
When `removeWorktree` is refused and the path from `taskGit(worktree, ["rev-parse", "--git-path", "modules"])`, resolved against the worktree, exists, the reason becomes:

> git keeps a worktree whose submodules were initialised (<git's line>); check them and any commits that exist only there with 'git -C <wt> submodule foreach "git status --short; git log --oneline HEAD --not --remotes"', then remove it with 'git worktree remove --force <wt>' in <root>

`cleanUp` keeps it in `kept`. Recovery's clean-up of the integrated lease repeats it on every run until the person removes the worktree.

### Docs
- **reference.md:**
  - the run-state files: `lock.json`'s `processSpace` field and the liveness rule;
  - "What a person does": the submodule row and the missing-location row;
  - the recovery of a deleted worktree.
- **design.md:** the ownership rules and the crash table.
- **README.md:** the `run.setup` and submodules note, and the note that every copy of ari that reads the run directory must be upgraded together.
- **SECURITY.md:** only a mention, because `processSpace` is a hash and stays in the git directory.
- `tests/cli/run-cleanup-docs.test.ts` asserts these texts and that the `lock.json` row lists `processSpace`.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: ari never runs git worktree prune: removing a task worktree whose directory is gone deletes only that worktree's registration, with git worktree remove <path> when git worktree list --porcelain names the path and nothing at all when it does not; recovery of a lease whose worktree directory is gone removes that registration before it drops the lease, but only while the worktrees location directory itself exists; when the location is missing, as on a volume that is not mounted, nothing is removed and the lease stays skipped and kept on every run with a reason that names the location and the commands to mount it or to remove the registration; when a person deletes a task worktree's directory, the next run starts the task afresh and integrates it, no git call of the run is worktree prune, and another worktree whose directory is missing keeps its registration
- AC-2: lock.json records processSpace, the sha256 of a fixed prefix with the kernel's boot id and the process's pid namespace (on Linux /proc/sys/kernel/random/boot_id and the target of /proc/self/ns/pid, on macOS kern.bootsessionuuid read through /usr/sbin/sysctl), never the raw values, and null when they cannot be read; a lock's owner is judged by its pid and start token when both processSpace values are present and equal, and otherwise exactly as before by its host name, so equal processSpace values make a lock this machine's even under a changed host name while different or missing ones never outweigh different host names; a dead lock written in this process space before a host rename is taken over, a lock with another processSpace and another host is refused as another machine's, a lock written by ari 0.10 (no processSpace key) reads and behaves as before, and ari doctor's run lock check uses the same rule
- AC-3: When git refuses to remove a task worktree whose submodules were initialised (its git directory, resolved through taskGit, holds modules), kept names that cause, the command that shows the submodules' state and the commits that exist only there (git -C <worktree> submodule foreach 'git status --short; git log --oneline HEAD --not --remotes') and the command a person runs to remove it (git worktree remove --force <worktree>), on every run until it is gone; no git call of ari passes --force to git worktree remove
- AC-4: docs/reference.md and docs/design.md describe the targeted removal, the missing-location rule, processSpace in lock.json and the lock rule, and README.md says that a run.setup which initialises submodules leaves each integrated task's worktree for a person to remove; the new documentation test asserts these texts and that lock.json's key list names processSpace; the earlier tasks' tests, the locked recovery, doctor, queue, integration and worktree suites pass unchanged and the command drift test passes

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Source.**
- `run-queue/worktree.ts`: `registeredWorktrees`, `removeWorktree`, the submodule reason.
- `run-queue/recovery.ts`: the missing-directory path and the missing-location rule.
- `run-queue/lock.ts`: `processSpace` and `ownedHere`.
- `services/process-space.ts` (new).
- `services/doctor/run-state.ts`: `lockCheck`.

**Tests (new).**
- `tests/cli/run-worktree-cleanup.test.ts`:
  - A task blocks on its first turn. A person deletes its worktree directory, and moves a separate linked worktree of their own away, to stand for an unmounted volume. Run 2 goes through `gitShim`. The test checks that `git-calls.log` has no `worktree prune`; that `git worktree list --porcelain` still names the moved worktree and no longer names the task's; and that the task is integrated in run 2. On `develop` the run skips the task with git's "missing but already registered" message.
  - `run.worktrees` is an ignored directory inside the checkout (`volume/trees`). A task blocks; the test moves `volume` away. Run 2 removes nothing: the lease is `skipped`, the worktree is kept with a reason naming the location, and `git worktree list --porcelain` still names it. After `volume` is moved back, run 3 reports the task `blocked` with its answer action again.
- `tests/cli/run-worktree-submodules.test.ts`. The fixture sets `protocol.file.allow always` in its own repository, adds a local submodule, and sets `run.setup` to `git -c protocol.file.allow=always submodule update --init --quiet`. The task is integrated and kept with the cause and both commands, in two runs in a row. No logged ari git call contains `--force`.
- `tests/services/run-lock.test.ts`: `ownedHere` for each combination of present, missing, equal and different `processSpace` values and equal or different hosts, including equal values with different hosts (this machine) and different values with different hosts (another machine); `readRunLock` of a 0.10 lock without `processSpace`; `processSpace()` returns null or 64 hex digits and is stable within a process.
- `tests/cli/run-lock-space.test.ts`, skipped where `processSpace()` is null:
  - a dead lock with `host: "renamed-host"` and this process space is taken over (recovered kind `lock`); `develop` refuses it;
  - a dead lock under another host name with another process space is refused as `RunInProgress` naming the host;
  - `ari doctor --json` reports the renamed-host lock as this machine's dead run.
- `tests/cli/run-cleanup-docs.test.ts`: the documentation texts of AC-4.

**Docs.** `docs/reference.md`, `docs/design.md`, `README.md`, `SECURITY.md`, and `packages/ariadne/AGENTS.md` if the ownership rule mentions hosts.

**Left alone.**
- `doctor/leftovers.ts`'s hint for ari's own temporary base worktrees. It is a person's command for a person to judge.
- Lease liveness, which uses pid and start tokens only.
- Integration logic.
- Fresh starts into a worktrees location that does not exist yet: `addWorktree` still creates it, as on `develop`.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
**Shared process-space identities.**
- **Risk:** two virtual machines resumed from one memory snapshot share both the boot id and the pid namespace, so a lock of one would be judged by the other's process table.
- **Mitigation:** that needs two such machines sharing one git directory; the identity changes at their next boot. Everything else (clones, containers built from one image, containers with their own pid namespace) gets different values or falls back to the host name, exactly as today. The reference names the case.

**Reboot after a rename.**
- **Risk:** a lock from before a reboot has another boot id; if the host was also renamed, the lock still looks foreign and a person must delete it, as today.
- **Mitigation:** the refusal's hint already names the file; the rename without a reboot, the common macOS case, is fixed.

**Unmounted mount points that stay as directories.**
- **Risk:** on Linux an unmounted mount point may remain as an empty directory, so the location exists and the missing-location rule does not fire.
- **Mitigation:** removing the registration loses no committed work (a task branch with commits is never deleted), and the agent's uncommitted files stay on the volume. The reference advises keeping `run.worktrees` inside the checkout or the volume mounted while runs go.

**Downgrade.**
- **Risk:** a lock written by this version carries `processSpace`, which ari 0.10 rejects as an unknown key, so it reports the lock as unreadable.
- **Mitigation:** the README asks every copy of ari reading the run directory to be upgraded together, as for other keys.

**Old git.**
- **Risk:** a git older than the one tested might refuse `git worktree remove` of a missing directory.
- **Mitigation:** the refusal is returned as `reason` and kept for a person. It is never forced.

**Submodule friction.** A repository whose setup initialises submodules collects kept worktrees until a person removes them. Automating that safely needs a check that every submodule commit is reachable outside the worktree. It is left for a later task, if the owner wants it.
