# Keep the run queue watching for new work

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
`ari run --all` runs every ready task and exits once nothing can be picked. Work that arrives later sits waiting for someone to restart the queue:

- **New tasks:** a person commits new ready contracts on the launch branch.
- **Approvals:** a person approves a design that a task was waiting on, in its worktree.
- **Answers:** a person answers a blocked task.
- **Retries:** a task that ended `unavailable` would succeed on a later try.

Someone who wants an autonomous loop has to wrap the command in a shell loop. That loop either starts a full run every few seconds, writing a report each time and pushing useful reports out of the retention window of 20, or it reacts slowly. Nothing tells it which refusals are worth retrying.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**One run's lifecycle.** `services/run-queue/queue.ts` (`runQueue`) holds the whole lifecycle of one run:
1. the refusals;
2. `lock.json`;
3. recovery;
4. the start rule;
5. the pick loop, or `runPool` with workers;
6. `finish`.

**Lease ownership.** A lease names the process that owns it, by pid and start token (`drive.ts` `freshLease`, `recovery.ts` `ownLease`). A live owner is adopted and waited on (`adoption.ts`). `ari run --task` refuses with `RunInProgress` while the owner lives (`run-handshake.ts`). So a process that ran a pass in-process and then kept living would look like a live owner of every lease it touched: a person's own run would adopt the leases and wait on the watch forever.

**Child processes.** Parallel workers already start child processes of the same executable, with the runtime flags it was started with (`services/run-worker-process.ts`, `workerArgv`). The supervisor reads each child's `--json` report or error document from its stdout.

**Interrupts.** `services/interrupts.ts` runs the registered cleanups and then calls `process.exit` with 129, 130 or 143. Code after `runQueue` therefore never runs after a signal in the same process.

**Output contract.** `ctx.output.result` may be called once per command, in text mode as well. JSON mode keeps stdout for that one document, and a refusal prints the framework's error document.

**Failures after the lock.** These end the run with `report.state` `failed` and a `reason` string, not a tag. A queue that stops for systemic causes (the agent cannot start, or two tasks ended `unavailable`) ends `finished` with a non-null `reason`.

**Unavailable leases.** These are retried on every run and counted per run in the lease (`unavailableRuns`). Two runs in a row block the task for a person.

**What makes a lease pickable** (`candidates.ts`) needs more than records:
- the worktree's trust record (`trustReady`);
- its frozen configuration and packs (`frozenInputsChanged`);
- its HEAD and task branch (`integrationDue`, rebase recovery);
- the active pointers of every worktree (`pointedTasks`).

**Configuration and pinned docs.** `run.workers` pairs a flag with a config key outside the gates hash. `run.setup` is in the trust subject, but `run.workers` is not. `docs/design.md` says "No daemon", which `tests/cli/run-docs.test.ts` pins.

No committed knowledge entry covers restarting the queue: `ari memory --search "run queue watch"` found only unrelated entries.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
1. **A watch inside one run, keeping the lock.**
   - **Cost:** the start rule, `picked`, the unavailable counter and the report all assume one pass per run. One report would grow forever. A person could not integrate their own fix with another run while the watch holds the lock.
2. **Ordinary runs in the watch's own process, gated by a change signature.**
   - **Cost:** the leases name the living watch process, so between passes they look owned. A person's `ari run --all` adopts them and waits on the watch, and `ari run --task` refuses. Releasing ownership after each pass would need new rules inside the queue.
   - **Signals:** `process.exit` cuts the loop off.
3. **A supervisor that runs each pass as a child `ari run --all --json`, gated by a change signature.**
   - **Strength:** every pass is an ordinary run whose process exits, so its leases name a dead owner, exactly as after a run a person started. The child's error document gives refusals their tags, and signals are the worker supervisor's existing pattern.
   - **Cost:** one process start per pass, and the signature must cover every input that can make a pick possible (a miss makes a pass late, never wrong).
4. **A documented shell loop.**
   - **Cost:** a report every cycle, no refusal classes, no gate on change.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 3. It changes nothing inside the queue, so every guarantee of `ari run --all` holds by construction, and the locked queue, recovery, worker and docs tests stay as they are.

**Module and flags.** A new `services/run-watch/` holds:
- the loop;
- the signature;
- the child process, reusing `workerArgv`'s runtime flags from `run-worker-process.ts`;
- the refusal classes.

`commands/run.ts` adds `--watch` and `--interval`. `domain/config.ts` adds `run.watchIntervalSeconds`: default 60, from 5 to 3600, outside the trust subject and the gates hash.

**The child.** A pass starts `ari run --all --json` in the launch checkout, with `--agent`, `--model` and `--workers` when given. It runs without `ARI_RUN` and with stdin not a terminal, so the trust check refuses instead of prompting. Its stdout is read as the report or the error document, and its stderr is passed through to the watch's stderr. The watch itself takes no lock and writes no lease.

**The signature.** A SHA-256 over:
- the launch `HEAD`. While the last report said `diverged`, the merge base of `HEAD` and `run.branch` is used instead, so new commits on a diverged branch, which a pass would not see, start nothing.
- the commit of `run.branch`;
- the bytes of every lease file;
- the active-task pointer of every worktree;
- for every leased worktree:
  - its `HEAD`;
  - its task branch;
  - its `.ari/config.json` and `.ari/packs/`;
  - the leased task's `.ari/tasks/<id>.md` and `.json`;
  - whether its trust record matches its configuration.

A missing file or worktree hashes as an explicit marker. The signature reads refs and files only. It takes no lock and starts nothing but `git rev-parse` and `git merge-base`.

**When the next pass starts.** The next pass starts when the current signature differs from a baseline, or when unavailable tasks are due a retry. Which baseline depends on what the previous pass did:

- **The pass did work:** according to its report, a task ran a turn (`turnCount` above 0) and ended in an outcome other than `unavailable`, or a task was settled or integrated. A task that ends `unavailable` has also run a turn, but it does not count as work. Otherwise its own lease rewrite (`state`, `unavailableRuns`) would start a follow-up pass at once, defeat the 15-minute floor, and block the task after one interval. The baseline is the signature taken right before that pass started. The pass's own changes therefore always start one follow-up pass, which re-reads everything a person did while the long pass ran: a contract committed on the launch branch, a design approved, a block answered.
- **The pass did no work:** the baseline is the signature taken right after it ended. Recovery rewrites the owner fields of leases on every pass, and this baseline absorbs that churn, so an idle queue settles instead of looping.
- **Unavailable retries:** when the previous report holds an `unavailable` task, the next pass also starts once 15 minutes have passed since that pass ended.

Taking the baseline only after the pass would miss what a person did during a long pass. Taking it only before the pass would loop on recovery's churn. Choosing by what the pass did gives one follow-up after real work and quiet afterwards.

Unrelated passes also retry `unavailable` tasks and count toward their two-runs-in-a-row block. The reference says so, and the 15-minute floor keeps a short outage from blocking tasks within one interval.

**Pass results:**

| What the pass produced | What the watch does |
| --- | --- |
| An error document tagged `RunConfigUncommitted`, `InvalidConfig`, `RunBranchUnusable`, `RunWorktreesLocation`, `ConfigNotTrusted` or `RunInProgress` | Wait one interval and try again, with one stderr line each time the cause changes |
| A report with `state` `failed` (such as the branch moving during a pass), or a child that exits without a report or an error document it can read (SIGKILL, the OOM killer, a crash) | Wait one interval and try again. Three such passes in a row end the watch with exit 1 |
| A report with `state` `finished` and a non-null `reason` (the queue stopped) | End with exit 1. This rule is pinned by a test |
| Any other error document (`RunInTaskWorktree`, usage) | End with that document's exit code |

`InsideRun` is checked once, before the first pass.

**A configuration that does not load.** When `.ari/config.json` is half-edited, `ari run --all` fails through `store.ts` `readJson` or the validation in `withValidation`. Both throw an untagged `Exit`, whose `_tag` is `Exit`, so the child's error document cannot tell this case apart.

The watch therefore reads the configuration itself, with `readConfig`, before it starts each child. When that throws, the watch treats it as the configuration being edited: it waits one interval, prints one stderr line per new message, and starts no child.

The `InvalidConfig` row stays for the commands that do tag it. A CLI test runs a real child against a broken configuration, so injected children cannot hide this path.

**Signals.** One interrupt handler lives as long as the watch.
- **During a pass:** it sends the child SIGTERM, waits up to 15 seconds as the worker supervisor does, then SIGKILL. The child's own handler writes its report as `interrupted`. The watch then exits with the signal's code.
- **Between passes:** it cancels the wait and exits with the signal's code.

No result document is printed after a signal.

**Output.**
- **stderr:** one line per pass start (`ari run: watch pass <n> (<cause>)`), one summary line per pass (counts, and each person action as `In <worktree>: <command>`) and one idle line (`ari run: watching; next check in <s>s`).
- **Result:** a watch that ends without a signal or refusal prints one result document `{ "watch": { "passes": [<run ids>], "startedAt", "endedAt", "reason" }, "report": <the last report or null> }`, rendered as text outside JSON mode.

**Docs.** The reference says a foreground watch that a person starts and stops is not a daemon; the pinned "No daemon" line stays. It also says that only the newest 20 reports are kept.

**Tests.** The service tests inject the clock, the wait and the child starter, so they count passes and signature reads without real time. The CLI tests cover usage, the idle line and a signal between passes, and one real pass with `--interval 5`.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: Each pass is a child `ari run --all --json` and the watch holds no lock or lease, so between passes every lease names a dead owner. A person's own runs recover it as after any finished run.
- AC-2: The next pass starts only when the signature changes. It covers HEAD (the merge base while diverged), the branch, the lease files, every worktree's pointer and each leased worktree's HEAD, branch, configuration, packs, task files and trust state, with markers for anything missing. Unavailable tasks alone start a pass after 15 minutes, and an unchanged state starts nothing.
- AC-3: Clearable error documents and failed reports are retried each interval, with one stderr line per new cause; three failed reports in a row end the watch with exit 1. A stopped queue ends it with exit 1, other error documents end it with their own exit code, and `InsideRun` is refused once, up front.
- AC-4: One interrupt handler stops the child or the wait and exits with the signal's code, without a result document. Otherwise the watch ends with exactly one result document, or the framework's error document for a refusal.
- AC-5: `--interval` (5 to 3600) and `run.watchIntervalSeconds` (default 60, outside trust and gates) set the period. Misuse of `--watch`, `--interval` and `--report` is a usage error with exit 2. The watch prints stderr lines at each pass start and when idle.
- AC-6: The reference and the design document describe the watch: every pass is an ordinary run, a foreground watch is not a daemon, unrelated passes retry unavailable tasks, and 20 reports are kept. The drift and docs tests pass.

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- `commands/run.ts` and `commands/run-render.ts`;
- a new `services/run-watch/`;
- `services/run-worker-process.ts` (sharing the runtime-flag helper);
- `domain/config.ts` and `domain/types.ts`, with `tests/domain/config.test.ts`, which pins the `run` defaults;
- new watch tests and new helpers named `run-watch*`;
- the reference, the design document and the README.

**Leaves alone:**
- everything in `services/run-queue/`;
- the lease and report schemas;
- the run ledger and the trust subject.

The queue, recovery, worker integration and docs tests are locked, and existing helpers are out of scope.

**Shared files.** The `.ari/config.json` change in this branch (the `claude` agent, `routing.default` and `review.agent` with `opus`) and the `autonomous` pack are not part of this design. A person made those changes, they are recorded in the task's history as the accepted contract change, and they are the same in the other task branches.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **A missed input** in the signature delays a pass until the next real change. The inputs come from what `candidates.ts` and recovery read today. A new pick condition added there later must also join the signature, and the reference must say so beside the pick order.
- **A follow-up pass can retry an `unavailable` task before its 15-minute floor.** This happens when another task in the same pass did real work. Every pass of the queue retries `unavailable` leases, and the watch does not change the queue, whose tests are locked. So the follow-up counts towards `UNAVAILABLE_RUNS_BEFORE_BLOCK`, and the task can be blocked for a person sooner than the floor implies. This is accepted: a block asks a person and loses no work. The floor only keeps the watch's own polling from causing the block. The reference says this under the watch, as AC-6 requires.
- **A short pass that did no work** takes its baseline after it ends, so a change a person makes during those few seconds waits for the next real change. A pass that did work never has this gap, because its follow-up pass re-reads everything.
- **The emptying of a leftover agent group** is not in the signature: a process ending is not a file change. Such a lease waits for the next real change, or for the person, who has to act on a leftover anyway.
- **Signals:** forwarding SIGTERM relies on the child's own interrupt handling, which the worker supervisor already depends on.
- **Polling cost:** one signature per interval reads every lease and a handful of files and refs per leased worktree, which stays small at the worker cap of 8. Tests count reads, not time.
- **Notifications** that a pass needs a person are a separate task. Its events come from each child run, and its deduplication against the previous report keeps a watch from repeating them.
