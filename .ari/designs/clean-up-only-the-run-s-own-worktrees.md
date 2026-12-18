# Clean up only the run's own worktrees and stale locks

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
Three places where the run queue cleans up after itself reach further than they should, or not far enough.

**`git worktree prune` (`run-queue/worktree.ts` `removeWorktree`).** It runs `taskGit(root, ["worktree", "prune"])` whenever the task worktree's directory does not exist. Prune drops the registration of every worktree whose directory is missing, not only the task's. In a scratch repository I moved a person's linked worktree to stand for an unmounted volume, ran prune, and lost its administrative directory, staged index included. Moved back, `git -C user-wt status` failed with "not a git repository".

The opposite gap exists too:
- `recovery.ts` `recoverPresent` only calls `removeLease` when a lease's worktree directory is gone.
- The registration stays. The next `git worktree add` at the same path fails with `'<path>' is a missing but already registered worktree; use 'add -f' to override, or 'prune' or 'remove' to clear` (git 2.54).
- So a person who deletes a task worktree's directory leaves a task that is `skipped` on every run, because `startNew` cannot create the worktree again.

Removing the registration is right only when the directory was really deleted. When `run.worktrees` points at a volume that is not mounted, every lease's directory is missing at once. Removing their registrations would let `startNew` delete a task branch that is still at its fork and create a new worktree at the same path on the root file system, while the agent's uncommitted work sits on the unmounted volume and is shadowed when it comes back.

**Host names in lock liveness (`run-queue/lock.ts` `lockLives`).** Every lock whose `host` differs from `hostname()` counts as alive. macOS renames hosts on network conflicts ("MacBook-Pro-2"), and a person can rename one at any time. After a crash, this machine's own stale lock then looks like another machine's run:
- `ari run --all` refuses with `RunInProgress` until a person deletes `lock.json`;
- `--watch` retries that refusal for ever;
- `doctor/run-state.ts` `lockCheck` makes the same comparison.

The host comparison is also the only guard against two supervisors that share a git directory over a network file system or a bind mount, so any replacement must never treat two different process tables as one.

**Submodules.**
- `git worktree remove` without `--force` refuses a worktree whose submodules were initialised: `fatal: working trees containing submodules cannot be moved or removed` (exit 128). Git checks for a `modules` directory in the worktree's own git directory (`git rev-parse --git-path modules` gives `.git/worktrees/<name>/modules`), or a populated gitlink. I reproduced both the refusal and the path with git 2.54.
- A `run.setup` with `git submodule update --init` therefore leaves every integrated task's worktree in `kept`. Since the first task of this area, `kept` already names `git worktree remove --force <worktree>`, but not why git refused or how to check the submodules first, so a person forcing the removal can lose a submodule commit that exists only there.
- ari must never pass `--force` to a task worktree. `git submodule deinit --all` alone does not help: I checked that git still refuses, because the `modules` directory stays.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**Package rules** (`packages/ariadne/AGENTS.md`):
- Task worktrees are never removed with `--force`.
- Every git call in a task worktree goes through `taskGit`, which tags failures `RunGitFailed`.
- Ownership that outlives a crash is a lease or lock file with a pid and a start token.
- An `Exit` while one task is started, resumed, integrated or taken back skips only that task (`boundary.ts` `withinTask`), and recovery has one guard (`recoverLease` → `keptAfterError`) that keeps the worktree with the cause.

**Existing code, as the two earlier tasks of this area left it.**
- `removeWorktree(root, worktree)` returns `Removal { removed, reason }` to `integrate.ts` `cleanUp` (and so `drive.ts` `integrateLease` and `cleanUpIntegrated`), `drive.ts` `discard`, and `recovery.ts` `removeCreating` and `restart`.
- Every refusal reaches `kept.ts` `keepRefused`, which lists the worktree's changed paths (`changedPaths`, a `git status` in the worktree) and whether it is locked (`worktreeLocked`, its own parse of `git worktree list --porcelain`), and builds the kept text with `actions.ts` `keptReason`: `<refusal>; [it holds changes in …; keep what you need, then ]remove the worktree with 'git worktree remove --force <wt>' in <root>, then run 'ari run --all' again`, with `'git worktree unlock <wt>' and then` first while it is locked. In a missing directory `changedPaths` fails, so the text would wrongly say that ari could not list its changes.
- `worktree.ts` `listedWorktrees` parses `git worktree list --porcelain -z` but drops prunable entries, which a registration check needs.
- `queue.ts` `listings` and `run-workers.ts` `crashed` call `drive.ts` `stageOf(lease.worktree)` for every lease; it is only safe on a missing directory because the worktree's git failure becomes an `Exit`.
- `location.ts` refuses a location outside the checkout under the temporary directory, so a test stands in for an unmounted location with an ignored directory inside the checkout that it moves away.
- Git messages are not localised by ari: there is no `LC_ALL`. So decisions come from porcelain output or the file system, never from stderr text.

**Run lock.**
- `RunLock` is `{ version, run, pid, host, start, root, branch, startedAt }`, read with a closed key list (`LOCK_KEYS`).
- `takeRunLock` writes `host: hostname()`; `refuseLiveLock` and `takeRunLock` share `lockLives`; `inProgress` picks its message by the same host comparison.
- `doctor/run-state.ts` `lockCheck` repeats the host comparison.
- `run-handshake.ts` `parentLock` reads the lock but compares only the pid, so it needs no change.
- `ownerAlive(pid, start)` asks the local process table, so it means something only for a lock written in the same process table.
- `process-identity.ts` runs a short synchronous `ps` with `LC_ALL=C` for start tokens and returns `null` on any failure; that is the pattern for a short synchronous probe.

**Process-table identity.**
- Linux: `/proc/sys/kernel/random/boot_id` is a random id for each boot, and the target of `/proc/self/ns/pid` (`pid:[4026531836]`) names the pid namespace. Two processes with equal values share one process table. Containers with their own pid namespace differ, even when they share the host's `/etc/machine-id`; containers started with the host's pid namespace match, correctly.
- macOS: `sysctl -n kern.bootsessionuuid` is a random id for each boot (verified on Darwin 27), and macOS has no pid namespaces.
- A machine id (`/etc/machine-id`, `IOPlatformUUID`) proves the same hardware or image, not the same process table: cloned virtual machines and containers built from one image share it.

**Compatibility.** Records and configs written by ari 0.10 must still read (owner decision). A 0.10 lock has no `processSpace` key.

**Committed knowledge consulted:**
- `when-a-piece-of-work-is`: before a worktree goes, check that nothing else depends on it. Targeted removal deletes exactly one registration, the missing-location rule removes nothing, and the submodule case is left to a person after an inspection command.
- `git-worktree-remove-refuses-a-locked`: a removal command printed for a locked worktree must name `git worktree unlock`. The new registration command for a missing directory follows it too.
- `mutation-checks-of-git-or-release`: git-changing tests run only in throwaway fixtures. Every new test builds its repository with `mkdtempSync` and never touches a remote.
- `ari-covers-the-run-loop-task`: no daemon or database. The process-space identity is one more field in the existing lock file.
- `no-source-or-test-file-may`: no file over 1000 lines, so the probe gets its own module.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
**Missing worktree directory.**
- **A.** Keep `prune`, but only when no other registration is prunable. That still races with a volume being unmounted between the check and the prune, and still removes a person's registration in that window.
- **B.** `git worktree remove <path>`, which git 2.54 accepts for a missing directory and which touches only that registration. Call it only when `git worktree list --porcelain -z` names the path, and only while the directory that holds the worktree exists. It costs one list call per missing directory.
- **C.** Delete `.git/worktrees/<name>` by hand. That bypasses git and depends on its internal layout.

**Lock liveness.**
- **A.** A random per-user token under `~/.ari`. It breaks for home directories shared across machines over NFS, where two machines would look like one, which is unsafe.
- **B.** A hashed machine id that decides whenever both locks carry one. Containers and cloned virtual machines share machine ids but not process tables, so a live run would look dead to its neighbour and two supervisors would run. Unsafe.
- **C.** A hashed process-table identity (boot id and pid namespace), used only as positive proof: equal values mean the pid check is valid; anything else falls back to today's host-name rule. It costs one file read and one `readlink` on Linux, or one `sysctl` call on macOS, once per process. A reboot changes the identity, so a lock from before a reboot under a renamed host still needs a person, as today.
- **D.** Ignore host names entirely. That is unsafe when the git directory sits on a shared file system.

**Submodules.**
- **A.** `deinit` the submodules ari's setup initialised and delete the worktree's `modules` directory. That can destroy submodule commits that exist only there.
- **B.** Name the cause in `kept`, with an inspection command that also lists commits found only there, beside the forced removal that `keptReason` already gives a person. It costs one `rev-parse` per refusal and never deletes data.

## Decision
<!--
The option you chose, and why it beats the others.
-->
I choose **B** for the missing directory, **C** for lock liveness and **B** for submodules. Each removes exactly what belongs to the run, or leaves the decision to a person; none parses localised git text; and none weakens the guard against two supervisors.

### Targeted removal
In `run-queue/worktree.ts`:
- `registeredWorktrees(root)` (in the new `run-queue/registrations.ts`) parses `taskGit(root, ["worktree", "list", "--porcelain", "-z"])` into every registration, prunable ones included: `{ path, locked }`. `registrationLocked` reads the lock from it, and `kept.ts` uses that instead of its own parse.
- Paths are compared through `location.ts` `realPathOf`, the real path of the deepest existing ancestor joined with the rest, so a missing worktree, or a missing location, still compares by the real path of what exists above it.
- The `prune` call is deleted. For an existing directory `removeWorktree` is unchanged: `git worktree remove <wt>` without `--force`.
- For a missing directory, `removeWorktree(root, worktree)`:
  1. If no registration names the worktree, it returns `{ removed: true }` and runs no removal at all.
  2. If the directory that holds the worktree (the `run.worktrees` location it was created in, `dirname(worktree)`) is missing, it removes nothing and returns `{ removed: false }` with the reason `the worktree location <location> is missing, so ari keeps the registration of <wt>; if the location is on a volume that is not mounted, mount it again; if it was deleted, or you no longer need the work in it, remove the registration with 'git worktree remove <wt>' in <root>, then run 'ari run --all' again`. The administrative directory of step 3 lives in the main checkout's git directory, so deleting the whole location (the default `.ari-worktrees` included) leaves the submodule repositories there, and the removal that this reason suggests would delete them. `removeRegistration` therefore looks the `modules` directory up before it checks the location, and while it exists the part after `if it was deleted, or you no longer need the work in it, ` starts with `note that removing the registration of <wt> also deletes <modules>, where git keeps the submodules that were initialised there, which may hold commits that exist nowhere else; check each with '<inspection>', keep what you need, then `.
  3. If the worktree's administrative directory (the entry of `git rev-parse --git-path worktrees` whose `gitdir` file points at `<wt>/.git`) holds `modules`, it removes nothing: `git worktree remove` of a missing directory deletes that administrative directory without any submodule check (verified with git 2.54), and with it the repositories of the submodules that `run.setup` initialised, which can hold commits that exist nowhere else. The reason is `the worktree directory <wt> is gone, but git keeps the submodules that were initialised there in <modules>, which may hold commits that exist nowhere else; check each with 'git --git-dir=<modules>/<name> --work-tree=. log --oneline HEAD --not --remotes', keep what you need, then remove the registration with 'git worktree remove <wt>' in <root>, then run 'ari run --all' again`. The inspection (`<inspection>` above, `actions.ts` `modulesInspection`) passes `--work-tree=.`: each submodule repository's configuration sets `core.worktree` to a path inside the deleted worktree, and without the option git stops with `cannot chdir` (exit 128) before it lists anything (verified with git 2.54); `log` never touches the work tree, so `.` is safe from any directory.
  4. Otherwise it runs `git worktree remove <wt>` with no `--force`. Success means removed. A refusal (a locked worktree) returns `<git's last line>; remove the registration with 'git worktree remove <wt>' in <root>, then run 'ari run --all' again`.
  - In steps 2 to 4 the command reads `'git worktree unlock <wt>' and then 'git worktree remove <wt>'` while the registration is locked.
- `Removal` is a discriminated union, `{ removed: true } | { removed: false; reason: string }`, so a refusal always carries its reason and no caller needs a fallback text.
- These reasons for a missing directory are complete: `keepRefused` lists them in `kept` as they are, instead of passing them through `keptReason`, whose path listing and `--force` advice fit only a directory that exists. `keptReason` builds its command with the same `registrationCommand`, with `--force`.

Because the rule lives in `removeWorktree`, every caller (clean-up after integration, `discard`, `removeCreating`, `restart`) follows it.

`recovery.ts` `recoverPresent` no longer drops a lease whose worktree directory is gone. `recoverMissing` first settles the lease's agent group through `agentFate`, exactly as `recoverWorktree` does for a worktree that is there. Before this change the stale registration made the fresh start fail, so a surviving agent never had a second agent beside it; once the registration goes, the same run starts the task again at the same path, so a live group must not be left running:
- a group whose leader still has the recorded start token is stopped through `stopProvenGroup` (`agent-stopped`);
- a group whose leader died while a member lives keeps the lease `leftover` with the `pgrep -l -g <pgid>` reason, and nothing is removed, so the promise that ari starts nothing there until the group is empty holds also when a person deletes the directory;
- otherwise (no agent, an exited or empty group, a reused pid) it goes on.

Then `recoverMissing` calls `removeWorktree`:
- Removed (the registration is gone, or there was none): it drops the lease, as before. The next pick starts the task afresh: `existingTaskBranch` deletes a task branch that holds nothing beyond the integration branch, and `addWorktree` succeeds because the registration is gone.
- Refused: it writes the lease `skipped` with that reason, no action and no agent, and keeps the worktree path with the same reason. A `blocked` or `waiting` lease is no exception: its action names a directory that is not there. That repeats on every run until the location is back, when recovery reads the worktree again and restores its state from the record (a blocked task gets its answer action back), or until a person removes the registration, when the lease is dropped as above.

The earlier task's recovery guard still covers a git failure here: a `git worktree list` that fails keeps the lease with the cause.

A run must not undo the rule itself. `addWorktree` is the only code that creates the location (`createLocation`, a recursive `mkdirSync`), for the first task that starts there. If another ready task started while the volume is away, it would create the location on the root file system. The next run would then find `dirname(<wt>)` present, remove the kept lease's registration and start that task afresh at the same path, which hides the agent's work and is covered in turn when the volume is mounted again. So `addWorktree` checks first:
- When the location directory is missing and `registeredWorktrees` lists worktrees inside it, it creates nothing and throws an `Exit` (tag `RunWorktreesLocation`, as for an unusable location): `the worktree location <location> is missing while git still lists the worktree <wt> in it` (every such worktree, comma-separated, as `the worktrees …` when there are several), with the hint `If the location is on a volume that is not mounted, mount it again; if it was deleted, remove the registration with 'git worktree remove <wt>' in <root>, then run 'ari run --all' again` (`each registration` and one command per worktree when there are several, with the unlock first for a locked one). For each listed worktree whose administrative directory holds `modules`, the same `note that removing the registration of <wt> also deletes <modules>, …` comes before the removal, joined by `; ` and followed by `, keep what you need, then `. The hint starts with a capital letter like every other `Exit` hint, because the CLI prints hints on their own line; `reasonOf` joins it to the message for a skipped task, as it does for every other run-queue hint.
- `startNew` already turns an `Exit` from `addWorktree` into a `skipped` task without a lease, so each fresh task is skipped with that reason on every run while the volume is away, and starts normally once it is back or the registration is gone.
- When git lists nothing inside the missing location, `addWorktree` creates it as before, through `location.ts` `createLocation`. A creation that fails with a file error (the directory above is not writable, as `/Volumes` on macOS, or a symbolic link on the way points nowhere) used to escape `withinTask` as a plain error and fail the whole run; it now throws an `Exit` tagged `RunWorktreesLocation`, `the worktree location <location> cannot be created: <cause>`, with the hint `Restore the directory that holds it (mount its volume again), or set run.worktrees in .ari/config.json to a directory that ari can create, then run 'ari run --all' again`, so only that task is skipped. Nothing is created through a dangling link.
- Containment is judged on real paths through `location.ts` `linkedPathOf`: like `realPathOf` it resolves the deepest existing ancestor, and it also follows a symbolic link whose target is missing (at most 40 hops), so a `run.worktrees` reached through a link to a volume that is away is recognised as the location that holds the volume's registrations. `resolveLocation` keeps `realPathOf`, so a dangling link is never resolved into a path that `createLocation` would then create on the root file system.

`drive.ts` `stageOf` returns `null` for a worktree that does not exist, so the final listing and a crashed worker's entry never read a missing directory.

### Process-space identity
A new `src/services/process-space.ts` exports `processSpace(): string | null`, computed once per process:
- **Linux:** the trimmed content of `/proc/sys/kernel/random/boot_id` and `readlinkSync("/proc/self/ns/pid")`.
- **macOS:** `Bun.spawnSync(["/usr/sbin/sysctl", "-n", "kern.bootsessionuuid"], { env: { ...process.env, LC_ALL: "C" } })`, by its absolute path so that `PATH` cannot change the answer; the pid namespace part is empty, because macOS has none.
- **Anything else, an empty boot id, a non-zero exit or any failure:** `null`.

The result is `sha256Hex(PROCESS_SPACE_PREFIX + boot + "\n" + namespace)` with `PROCESS_SPACE_PREFIX = "ari-run-lock\n"`. The raw values never leave the function.

In `run-queue/lock.ts`:
- `RunLock` gains `processSpace: string | null`, read with `readOptional`, so that a missing key reads as `null`; a present value must be `null` or 64 lowercase hex digits. `LOCK_KEYS` adds `processSpace`.
- `takeRunLock` writes `processSpace: processSpace()`.
- An exported `ownedHere(lock, here = { host: hostname(), processSpace: processSpace() })` returns `true` when both `processSpace` values are non-null and equal, and otherwise `lock.host === here.host`, exactly today's rule.
- `lockLives` becomes `!ownedHere(lock) || ownerAlive(...)`.
- `inProgress` picks its message with the same function, keeping today's wording: "on host <host>", "If no ari run is running on <host>, delete <lock>".

`doctor/run-state.ts` `lockCheck` uses `ownedHere`, so a dead lock of this process space under an old host name is reported as this machine's dead run, with the hint that the next run takes it over. Its `run leases` hint changes from "drops leases whose worktree is gone" to the new rule: the next run removes the registration and drops such a lease, but keeps one whose worktree location is missing.

### Submodule reason
When `removeWorktree` is refused for an existing directory, and the path from `taskGit(worktree, ["rev-parse", "--git-path", "modules"])`, resolved against the worktree, exists, the refusal becomes:

> git keeps a worktree whose submodules were initialised (<git's line>); check their state and the commits that exist only there with "git -C <wt> submodule foreach 'git status --short; git log --oneline HEAD --not --remotes'"

git checks the lock before the submodules, so for a locked worktree git's line names the lock. The registration lookup then reports the lock, and the refusal reads `<git's line>; its submodules were initialised too; check their state and the commits that exist only there with "…"` instead, so `kept` never names the wrong cause.

`keepRefused` then adds, through `keptReason`, the paths that hold changes and the person's removal: `remove the worktree with 'git worktree remove --force <wt>' in <root>, then run 'ari run --all' again` (after `git worktree unlock <wt>` while it is locked). A failing `rev-parse` leaves git's own refusal unchanged. `cleanUp` keeps it in `kept`, the lease stays at `integration` with `integrated, but <refusal>`, and recovery's clean-up of the integrated lease repeats it on every run until the person removes the worktree. No git call of ari passes `--force` to `git worktree remove` of a task worktree; ari's own temporary base worktree for the regression gate and the review (`base-worktree.ts`) is a different thing, which ari creates and removes itself with `--force`, and the docs say "of a task worktree".

### Docs
- **reference.md:**
  - "Run state": the `lock.json` row lists `processSpace` and the liveness rule;
  - "Run queue errors": the `RunInProgress` row;
  - the recovery paragraph: the targeted removal and the missing-location rule, including the fresh starts that it skips while the location is away;
  - "What a person does": a `skipped`, kept row for a missing worktree location, and a `kept` row for an integrated worktree with initialised submodules;
  - the doctor's `run lock` row.
- **design.md:** the ownership paragraph of "Unattended runs" (targeted removal, missing location, `processSpace`) and the crash table's row for a crashed worker whose worktree is gone; the `run/lock.json` row of the state table.
- **README.md:** the `run.setup` paragraph says that a `run.setup` that initialises submodules leaves each integrated task's worktree for a person to remove, and the upgrade note says that a lock written by this version carries `processSpace`, which an older ari rejects, so every copy of ari that reads the run directory must be upgraded together.
- **SECURITY.md:** one sentence: `lock.json` holds only a hash of the boot and pid-namespace ids, never the raw values, and stays in the git directory.
- **AGENTS.md:** the run-queue rules name `process-space.ts` beside `process-identity.ts`, and say that ari removes a task worktree's registration only through `removeWorktree`, never with `git worktree prune`.
- `tests/cli/run-cleanup-docs.test.ts` asserts these texts and that the `lock.json` row lists `processSpace`.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: ari never runs git worktree prune: removing a task worktree whose directory is gone deletes only that worktree's registration, with git worktree remove <path> when git worktree list --porcelain names the path and nothing at all when it does not; recovery of a lease whose worktree directory is gone removes that registration before it drops the lease, but only while the worktrees location directory itself exists; when the location is missing while git still lists the worktree, as on a volume that is not mounted, nothing is removed and the lease stays skipped and kept on every run, until the location is back or a person removes the registration, with a reason that names the location and the commands to mount it or to remove the registration; when a person deletes a task worktree's directory, the next run starts the task afresh and integrates it, no git call of the run is worktree prune, and another worktree whose directory is missing keeps its registration
- AC-2: lock.json records processSpace, the sha256 of a fixed prefix with the kernel's boot id and the process's pid namespace (on Linux /proc/sys/kernel/random/boot_id and the target of /proc/self/ns/pid, on macOS kern.bootsessionuuid read through /usr/sbin/sysctl), never the raw values, and null when they cannot be read; a lock's owner is judged by its pid and start token when both processSpace values are present and equal, and otherwise exactly as before by its host name, so equal processSpace values make a lock this machine's even under a changed host name while different or missing ones never outweigh different host names; a dead lock written in this process space before a host rename is taken over, a lock with another processSpace and another host is refused as another machine's, a lock written by ari 0.10 (no processSpace key) reads and behaves as before, and ari doctor's run lock check uses the same rule
- AC-3: When git refuses to remove a task worktree whose submodules were initialised (its git directory, resolved through taskGit, holds modules), kept names that cause, the command that shows the submodules' state and the commits that exist only there (git -C <worktree> submodule foreach 'git status --short; git log --oneline HEAD --not --remotes') and the command a person runs to remove it (git worktree remove --force <worktree>), on every run until it is gone; no git call of ari passes --force to git worktree remove
- AC-4: docs/reference.md and docs/design.md describe the targeted removal, the missing-location rule, processSpace in lock.json and the lock rule, and README.md says that a run.setup which initialises submodules leaves each integrated task's worktree for a person to remove; the new documentation test asserts these texts and that lock.json's key list names processSpace; the earlier tasks' tests, the locked recovery, doctor, queue, integration and worktree suites pass unchanged and the command drift test passes

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Source.**
- `run-queue/registrations.ts` (new): `registeredWorktrees`, `registrationOf`, `registrationLocked`, the missing-directory path of `removeWorktree` (`removeRegistration`, with the `modules` check), and `requireVisibleLocation`.
- `run-queue/worktree.ts`: `removeWorktree`, the submodule check with the lock-aware wording, and the location check and `createLocation` of `addWorktree`.
- `run-queue/location.ts`: `realPathOf` exported, `linkedPathOf` and `createLocation`.
- `run-queue/actions.ts`: the texts of the missing-location, registration, left-modules and submodule reasons; `registrationCommand` with a `force` flag, which `keptReason` reuses.
- `run-queue/kept.ts`: `registrationLocked` instead of its own parse; a missing directory's reason kept as it is.
- `run-queue/recovery.ts`: `recoverMissing`, which settles the agent group first.
- `run-queue/integrate.ts`: `cleanUp` without the refusal fallback, now that `Removal` always carries its reason.
- `run-queue/drive.ts`: `stageOf` of a missing worktree.
- `run-queue/lock.ts`: `processSpace` and `ownedHere`.
- `services/process-space.ts` (new).
- `services/doctor/run-state.ts`: `lockCheck` and the `run leases` hint.

**Tests (new).** Each reproduces its scenario through `ari run --all` in a throwaway fixture, and fails on the code before this change.
- `tests/cli/run-worktree-cleanup.test.ts`:
  - A task blocks on its first turn. A person deletes its worktree directory, and moves a separate linked worktree of their own away, to stand for an unmounted volume. Run 2 goes through `gitShim`. The test checks that `git-calls.log` has no `worktree prune`; that `git worktree list --porcelain` still names the moved worktree and no longer names the task's; and that the task is integrated in run 2. Before this change the run skips the task with git's "missing but already registered" message.
  - `run.worktrees` is an ignored directory inside the checkout (`volume/trees`). Task `a` blocks; the test moves `volume` away and a person readies a second task `b`. Two runs remove nothing and create nothing: `a`'s lease is `skipped`, its worktree is kept with a reason naming the location and both commands, `git worktree list --porcelain` still names it, `b` is `skipped` with the reason naming the location and `a`'s worktree, `volume` is not created again, and no logged call is a `worktree remove` or `worktree prune`. After `volume` is moved back, the next run reports `a` `blocked` with its answer action again and integrates `b`.
  - The same start, but with `volume` away a person runs `git worktree remove <wt>`; the next run starts the task afresh and integrates it.
  - `run.worktrees` is `<outside>/link/trees`, with `link` a symbolic link to `<outside>/volume` (the ari process gets its own `TMPDIR`, so the location is not under the temporary directory). Task `a` blocks, `volume` is moved away and `b` is readied: the run ends `finished`, `a`'s lease is `skipped`, and `b` is skipped with the hidden-location reason naming `a`'s worktree. After a person removes `a`'s registration, the next run ends `finished` with `a` and `b` skipped with `cannot be created`, and creates nothing. Before the fix both runs ended `failed` with a plain `ENOENT`.
  - A run is killed (SIGKILL) while the agent of `a` waits; a person deletes the worktree. The next run stops the proven group (`agent-stopped`, the leader is dead), and integrates the task with exactly two agent turns. Before the fix the old group kept running beside the new agent.
  - The same, but the test kills the group's leader and keeps a member alive: the next run reports `a` `leftover` with the `pgrep` reason, starts no agent and keeps the registration; once the member is gone the run after integrates the task.
- `tests/cli/run-worktree-submodules.test.ts`. The fixture adds a local submodule (`-c protocol.file.allow=always`, because the test preload only allows the file protocol for a person's own commands) and sets `run.setup` to `git -c protocol.file.allow=always submodule update --init --quiet`.
  - The task is integrated and its worktree kept with the cause and both commands, in two runs in a row. No logged ari git call removes a worktree with `--force` or `-f`.
  - `run.setup` also locks the worktree: the kept reason starts with git's lock refusal, says the submodules were initialised too, gives the inspection and the unlock-then-force commands, and never claims the submodules as git's cause.
  - The task blocks, a person deletes its worktree directory: the next run keeps the lease `skipped`, names `.git/worktrees/a/modules` with the inspection command, and leaves both the registration and the submodule repository in place. Before the fix the run deleted them and started the task afresh.
- `tests/services/run-lock.test.ts`: `ownedHere` for each combination of present, missing, equal and different `processSpace` values and equal or different hosts, including equal values with different hosts (this machine) and different values with different hosts (another machine); `readRunLock` of a 0.10 lock without `processSpace` and the refusal of a malformed one; `takeRunLock` writes `processSpace()`; `processSpace()` is null or the sha256 of the prefix and this platform's raw values, and is stable within a process.
- `tests/cli/run-lock-space.test.ts`, skipped where `processSpace()` is null:
  - a dead lock with `host: "renamed-host"` and this process space is taken over (recovered kind `lock`);
  - a live lock of this process space under another host name is refused as a live run here;
  - a dead lock under another host name with another process space is refused as `RunInProgress` naming the host;
  - `ari doctor --json` reports the renamed-host lock as this machine's dead run.
- `tests/cli/run-cleanup-docs.test.ts`: the documentation texts of AC-4.

**Docs.** `docs/reference.md`, `docs/design.md`, `README.md`, `SECURITY.md`, `packages/ariadne/AGENTS.md`.

**Left alone.**
- `doctor/leftovers.ts`'s `git worktree prune` hint for ari's own temporary base worktrees: it is a person's command for a person to judge, never run by ari.
- Lease liveness, which uses pid and start tokens only, and `run-handshake.ts`, which compares only the pid.
- Integration logic.
- Fresh starts into a worktrees location that does not exist yet and holds no registered worktree: `addWorktree` still creates it, as before.
- The `recovered` kinds: no new kind. Dropping the lease of a deleted worktree stays silent, as before, apart from the existing agent kinds (`agent-stopped`, `agent-gone`, `pid-reused`) that settling its agent group adds, so a report stays readable by ari 0.10.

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
- **Mitigation:** removing the registration loses no committed work (a task branch with commits is never deleted), and the agent's uncommitted files stay on the volume. A worktree that a person locked, as git advises for portable devices, is never removed: `git worktree remove` refuses it and the lease is kept with the unlock command. The reference says that on Linux a mount point stays as an empty directory, and advises setting `run.worktrees` to a subdirectory of the volume or keeping the volume mounted while runs go; the documentation test pins that sentence.

**A deleted location inside the checkout.**
- **Risk:** a person who deletes the whole default `.ari-worktrees` directory, rather than one worktree in it, meets the missing-location rule: every kept lease and every fresh task is skipped until the location is back or each listed registration is removed by hand. ari cannot tell a deleted directory from the subtree of a volume that is not mounted: a volume mounted at `<checkout>/volume`, with `run.worktrees` set to `volume/trees`, leaves an empty `volume` directory behind when it is unmounted, so "inside the checkout and not a mount point" is no proof of deletion, and treating it as one would shadow the volume's worktrees.
- **Mitigation:** AC-1 asks for the rule for every missing location, and changing that needs the owner's decision on the contract. A narrower rule would cover the default case: a location whose parent is the main checkout's root and that `lstat` reports as absent cannot be the subtree of a volume that is not mounted, because a volume mounted at the location itself leaves an empty mount point behind (the Linux caveat above). Under it ari would remove each missing task worktree's registration there, still keeping one whose administrative directory holds `modules`. It is left for the owner to adopt through a contract change. Meanwhile the reasons say "if it was deleted" beside "a volume that is not mounted", and the reason of a skipped fresh task names every registration git lists in the location, each with its own command, so a person can clear them in one pass.

**Submodule repositories of a deleted worktree.**
- **Risk:** `git worktree remove` of a missing directory deletes `.git/worktrees/<name>/modules` with no check, and with it submodule commits that may exist nowhere else.
- **Mitigation:** ari looks up the worktree's administrative directory through the `gitdir` files under `git rev-parse --git-path worktrees` and removes nothing while it holds `modules`; the lease stays `skipped` and kept with the inspection command until a person removes the registration. A `worktrees` directory or `gitdir` file that exists but cannot be read raises an `Exit` tagged `RunTaskUnreadable` that names the path, so the recovery guard keeps the lease with that cause and removes nothing, instead of the plain file error failing the whole run.

**A registration that disappears while the location is missing.**
- **Risk:** if something else prunes the registration while the volume is away, the lease is dropped and the task starts afresh on the root file system.
- **Mitigation:** that needs a person or another tool to remove the registration first; ari itself never prunes, and the uncommitted work it would shadow already lost its link to the repository at that point.

**Downgrade.**
- **Risk:** a lock written by this version carries `processSpace`, which ari 0.10 rejects as an unknown key, so it reports the lock as unreadable.
- **Mitigation:** the README asks every copy of ari reading the run directory to be upgraded together, as for other keys.

**Old git.**
- **Risk:** a git older than the one tested might refuse `git worktree remove` of a missing directory.
- **Mitigation:** the refusal is returned as `reason` and kept for a person with the command. It is never forced.

**Submodule friction.** A repository whose setup initialises submodules collects kept worktrees until a person removes them. Automating that safely needs a check that every submodule commit is reachable outside the worktree. It is left for a later task, if the owner wants it.
