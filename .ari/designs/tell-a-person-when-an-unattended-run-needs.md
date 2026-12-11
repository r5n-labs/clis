# Tell a person when an unattended run needs them

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
`ari run --all` exists so that nobody has to watch agents work. But the moments that need a person only show up in the run report:

- a design waiting for approval;
- a blocked question;
- a rebase conflict in `integration`;
- processes left over from an agent group;
- a task that keeps failing as `unavailable`.

A long queue, and even more a watching queue, can wait hours on a decision that takes a minute. The only signal today is bare `ari` suggesting `ari run --report` the next time someone types it.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**Where outcomes change during a run.**
- `services/run-queue/drive.ts` `record` is the only caller of `upsertTask`.
- The recovery at run start sets lease states and saves the report without `record`: `recovery.ts` sets `leftover`, `integration`, `skipped` and the waiting states, and `adoption.ts` `settleRecovered` saves them. Only `endAdoption` calls `record`.
- `queue.ts` `listings` adds entries for leases left from earlier runs.
- `finish` sets the final `state` and `reason` after the queue's interrupt handler is released.

**Per-run reports.** Every run starts with an empty report. Invalid contracts, existing branches, retried `unavailable` leases and rebase conflicts produce the same entry on every run.

**Where the loops wait.**
- The one-worker loop (`queue.ts` `work`) runs a whole agent inside `next.start()`.
- The supervisor (`run-workers.ts`) settles integrations, skips and waits inside `refill`, then blocks in `nextEvent` until a child exits.

**Starting configuration commands.** `runTrustedProcess` (`agent-process.ts`) is the guarded start for configuration commands. Today it hard-codes `stdin: "ignore"` and inherits stderr when no recorder is given. `reapGroup` reaps the group after the leader exits, whereas `stopProvenGroup` alone gives up once the leader is gone. The ledger's `openLog` opens with `wx`, so a log cannot be appended to.

**Trust.** `services/trust/subject.ts` adds a key only when it is set (`run.setup`), so older digests stay valid. `tests/services/trust.test.ts` pins the list. The trust check is done before `lock.json` is taken, and on a terminal it can prompt.

**Configuration.** `tests/domain/config.test.ts` pins the parsed `run` defaults. `readEnvNames` (`domain/agents-config.ts`) validates environment name lists and is private.

No committed knowledge entry covers notifications: `ari memory --search "notify notification run"` found none.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
1. **Built-in desktop notifications** (`osascript`, `notify-send`).
   - **Cost:** platform code in ari, no path to chat or e-mail, and ari would be choosing how people want to be told.
2. **A configured command fed one JSON event on stdin per notable change.**
   - **Cost:** a person writes a short script. In return it reaches any channel through a stable, documented schema.
   - **Risk:** it is a configuration command, so it goes through trust like the rest.
3. **A JSON Lines feed only.**
   - **Cost:** something else must watch the file, which brings back the original problem. The run ledger already gives a machine reader the raw events.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 2, with the safeguards that the other configuration commands already have.

**Configuration.** `run.notify` is `{ "command": [argv…], "env": [names], "timeoutSeconds": 10 }`:
- `command` is a non-empty argv array;
- `env` is validated by the exported `readEnvNames`, and naming `ARI_RUN` or a git location variable is a configuration error;
- `timeoutSeconds` goes from 1 to 60.

When `run.notify` is not set, it is absent from the parsed configuration and from the trust subject, so existing digests and the pinned defaults stay as they are. When it is set, it joins the subject as `runNotify`, and `describeCommands` lists it as `run.notify` with its environment. It is outside the gates hash.

**Events.** `services/run-notify/` keeps a queue of events on the run:
- **Task events.** A `task` event is queued when a task enters `waiting`, `blocked`, `integration`, `leftover` or `unavailable`, or is `integrated`:
  - from `record`, when the outcome differs from the entry already in the report;
  - from the recovery at run start, when a lease's state before and after settling differ.

  `skipped` is never announced, because it repeats on every run.
- **Run event.** `finish` queues one `run` event, with `state` (`finished` or `failed`), `reason` and counts per outcome.
- **Leftovers.** `listings` queues nothing.
- **Deduplication.** Before sending, an event whose task and outcome equal that task's entry in the newest earlier report is dropped. A task that stays waiting, or keeps hitting the same conflict, is announced once, not on every run or watch pass.

An event is `{ "version": 1, "kind": "task" | "run", "run", "root", "branch", "task": {…} | null, "summary": {…} | null }`. The `task` part copies `id`, `outcome`, `stage`, `reason`, `action`, `worktree` and `design` from the report entry.

**When events go out.** Queued events are sent:
- at the top of every pass of the one-worker loop, so an event that adoption recorded goes out before the next agent turn;
- after each `candidate.start()`;
- before the supervisor waits in `nextEvent`, so what `refill` settled goes out before a long agent turn;
- in `finish`, in this order: set the final state, send, add warnings, save the report.

**The notify process.** It is started through `runTrustedProcess`, with these additions:
- an optional `stdin` payload;
- `reapGroup: true`, so background children of a notifier are reaped;
- a notify-only recorder that appends stdout and stderr to `run/logs/<run>/notify.log`.

The log has mode 0600, in a directory of mode 0700, and is pruned with the run's other logs. Launches never enter the turns file. The process runs in the main checkout with `minimalEnvironment(env)` and registers its own interrupt cleanup, because `finish` runs after the queue's handler is released.

**Failures.** The sender uses a trust check that never prompts (trust was already settled before the lock) and catches every error:
- a trust refusal;
- a command that cannot start;
- a non-zero exit;
- a timeout (the timeout plus up to 10 seconds of stop grace and output drain).

Each such cause adds at most one line to `report.warnings` per run and changes nothing else.

**Interrupted runs.** The interrupt handler sends nothing, because the person who sent the signal already knows.

**Not covered.** Single `ari run --task <id>` runs send no events. Worker children are such runs, so they cannot send duplicates.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: With `run.notify` set, `ari run --all` sends one event each time a task enters `waiting`, `blocked`, `integration`, `leftover` or `unavailable`, or is `integrated`, whether from `record` or from recovery at run start. It sends one more when the run ends `finished` or `failed`. An event matching the newest earlier report is not sent again, and `skipped` is never announced.
- AC-2: The notify process runs in the main checkout with the event on stdin and the minimal environment plus named variables (`ARI_RUN` and git location names are rejected). Its group is reaped at exit or timeout, it appends to `notify.log` with mode 0600, and it never enters the turns file. Failures add at most one warning per cause, never prompt, and never change outcomes, the report state or the exit code.
- AC-3: `run.notify` is absent from the parsed configuration and the trust subject unless set, so existing digests are unchanged. Setting or changing it needs trust before the run takes its lock, and the trust prompt lists it with its environment.
- AC-4: Events are sent at the top of each one-worker pass, after each candidate start, before the supervisor waits for a worker, and in `finish` before the report is saved, with one worker and with parallel workers. An interrupted run sends no run event.
- AC-5: The reference documents `run.notify`, every event field and the send points. The design document and `SECURITY.md` say what the event carries, that `run.notify` is in the trust record and where its log lives, and the drift test passes.

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- `services/run-queue/` (queueing events in `record`, recovery and `finish`, and sending at the loop points);
- `services/run-workers.ts` (sending before `nextEvent`);
- a new `services/run-notify/`;
- `services/agent-process.ts` (the `stdin` option);
- `services/run-ledger/` (an appending notify log and its pruning);
- `services/trust/subject.ts`;
- `domain/agents-config.ts` (exporting `readEnvNames`), `domain/config.ts` and `domain/types.ts`;
- new tests `tests/cli/run-notify*.test.ts`, plus the trust and config tests and shared helpers;
- the reference, the design document, the README and the root `SECURITY.md`.

**Leaves alone:**
- the report schema;
- the pick order and integration;
- the turns file's schema;
- single `ari run`.

The queue and worker integration tests are locked.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **Reach:** the event carries absolute paths (which name the home directory), task ids and `reason`. `reason` holds agents' questions and git's stderr, so it is untrusted text that may carry chat markup or mentions. A notifier that posts to a chat service sends all of that there. `SECURITY.md` must say so and add `run.notify` to its trust-record lists. Those lists already leave out `run.setup`, which this change should fix too.
- **Slow or hanging notifier:** one costs up to 70 seconds per event. The timeout and the warning keep it from stopping the queue. Sending in the background would avoid even that delay, but it would leave processes that outlive the step, which the process rules forbid.
- **Deduplication** compares only with the newest earlier report. A task that flips between two states across runs is announced each time it changes, which is intended.
- **Merge order with the watch task:** both touch the run area lightly, through disjoint files except the docs, so either can merge first.
