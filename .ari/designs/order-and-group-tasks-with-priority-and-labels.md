# Order and group tasks with priority and labels

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
**Order.** `ari next` and `ari run --all` start fresh ready tasks in order of dependency depth, then id. The order of the work therefore depends on how tasks are named: a security fix called `zz-...` waits behind a cosmetic task called `aa-...`. A person who runs a queue unattended cannot say "this first" without renaming tasks or adding fake dependencies.

**Grouping.** Nothing shows the tasks that serve one ticket, epic or release together. Team trackers (GitHub Issues, Linear, Jira) hold the ticket and ari tasks are its implementation plan, but nothing records the link.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**Contract keys.** `domain/contract.ts` reads the front matter with a strict key list, so an older ari rejects a contract that uses a new key. That older ari includes a pinned `ari verify` in CI and the global `ari` that the git hooks run, because `ari verify` parses every contract. The contract hash is the hash of the text.

**Frozen contracts.** A contract is frozen at start:
- editing it stops `ari done` and the queue's resumption (`frozenInputsChanged`) until a person accepts the change;
- a done contract must never change (`evidence-integrity.ts`).

So the keys belong in the contract before start, and done tasks cannot be labelled after the fact.

**Where tasks are ordered.**
- `domain/next.ts` `startableTasks` sorts by dependency depth, then id. Both `ari next` (step 4) and the queue's fresh-task part (`candidates.ts` `freshTasks`) call it.
- In the queue, leases always come before fresh tasks.
- Steps 3 (adopt) and 6 (first draft) of `ari next` use id order.
- `tests/domain/next.test.ts` pins today's orders.

**The session brief** (`services/hooks/brief.ts`) sorts active and ready tasks by status, then id. It ignores depth and does not leave out tasks held elsewhere.

**Pinned documents.**
- The type `Contract` is built literally in `tests/domain/contract.test.ts`, and a parsed contract is compared there with `toEqual`.
- The `--new` document (`NewTaskDocument = TaskSummary & …`) is pinned in `tests/cli/task.test.ts`, `mcp-parity.test.ts` and `design.test.ts`.
- `taskSummary` (`services/documents.ts`) builds both the list rows and the `--new` document.
- `tests/cli/workflow.test.ts` pins a list row exactly as `{ id, pack, status, title }`.

**Flags.** `commands/task.ts` limits `--pack` and `--scope` to `--new`, and `--status` to the list without an id or mode, and keeps invalid rows in the filtered list.

No committed knowledge entry covers task ordering: `ari memory --search "priority order labels"` found none.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
1. **A numeric priority or WSJF fields** (value, time criticality, risk reduction, job size).
   - **Cost:** numbers invite false precision, and WSJF needs four estimates per task that agents would make up. Neither reads at a glance.
2. **Four named levels inherited along dependencies, plus free-form labels, as optional contract keys.**
   - **Cost:** two keys, one sort change and one brief change.
3. **Epics and releases as entities of their own.**
   - **Cost:** a second file kind with its own lifecycle and gates, when the team tracker already holds that hierarchy.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 2.

**The keys.** `domain/priority.ts` holds the levels (`critical`, `high`, `normal`, `low`), their ranks and the effective priority. `Contract` gains the optional fields `priority?` and `labels?`. They stay absent when the front matter omits them, so a contract without them parses to the same value, hashes the same and leaves the pinned tests untouched.

Every reader goes through `priorityOf(contract)`, which defaults to `normal`, and `labelsOf(contract)`, which defaults to none.

**Validation, in two places.**
- **The parser** checks only the enum and that `labels` is a list of strings, so one bad label never makes a task unreadable.
- **`contractProblems`** reports duplicates, empty labels, labels with whitespace or a comma (the CLI separates lists with commas), more than 20 labels and labels over 100 characters, one problem per field.

The documented convention for a ticket is `ticket:<system>:<id>`.

**Effective priority.** A task's effective priority is the highest of its own and that of every `ready` or `draft` task that depends on it, directly or through other `ready` or `draft` tasks. Active, blocked and done tasks never count, because a task starts only when all its dependencies are done.

It is computed by a reverse-reachability walk over the dependency graph, with a visited set per start. It does not use the memoised depth walk, which caches values inside a cycle. Unknown and unreadable tasks contribute nothing.

A draft counts in `ari next`, which reads the worktree, but not in the queue, which reads the tip where uncommitted drafts are absent. The reference states this difference.

**The sort.**
- `startableTasks` sorts by effective rank, then depth, then id.
- The draft step of `ari next` sorts by effective rank, then id.
- The adopt step keeps id order: adopting is recovery, and a priority there would add nothing.
- In the queue, priority orders only the fresh ready tasks. Leases keep their place before them.

**The brief.** After the active tasks, it orders the ready tasks it lists with `startableTasks`, so depth and priority now apply to it. This changes the brief's order even in a repository that never uses `priority`, and the reference says so.

**Commands.**
- `ari task --new` gains `--priority <level>` and `--label <list>`. They are written with `yamlString` only when given, so the template and the `--new` JSON document are unchanged otherwise.
- Without `--new`, `--label <list>` filters the list to tasks carrying at least one listed label (exact and case-sensitive), combines with `--status` and keeps invalid rows.
- `--priority` without `--new`, and `--label` with an id or another mode, are usage errors.
- One flag name serves both uses, to avoid a `--label`/`--labels` pair that did-you-mean would confuse.
- List rows and the single-task view show the priority (when it is not `normal`) and the labels.

**JSON shapes.** In JSON, list rows and the single-task view add `priority` and `labels` only when the contract declares them, through a list-row builder of their own. `taskSummary` and the `--new` document it feeds stay as they are.

A repository that never uses the keys therefore produces byte-identical documents. Every pinned shape holds: `task.test.ts`, `mcp-parity.test.ts`, `design.test.ts` and `workflow.test.ts`.

`workflow.test.ts` is outside the scope and no contract check runs it, so the implement stage runs the whole package suite (`bun test packages/ariadne/tests --timeout 30000`) before `ari done`. It records that run in a task note.

**Not in the gates hash.** Neither key is in the gates hash or the trust subject.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: `priority` and `labels` are optional `Contract` fields, absent when omitted and read through defaulting helpers. The parser checks shape, and `contractProblems` checks content (duplicates, empty, whitespace, commas, 20 labels, 100 characters). A contract without them parses, hashes and orders as before.
- AC-2: Fresh startable tasks sort by effective priority, then depth, then id, in `ari next` and the queue. Effective priority comes from `ready` and `draft` dependents, directly or through each other, by a walk that is safe with cycles. Leases keep their place, the adopt step keeps id order, and the draft step sorts by effective priority, then id.
- AC-3: `ari task --new` accepts `--priority` and `--label`, written with `yamlString` only when given, and its document is unchanged otherwise. `--label` filters the list exactly, combines with `--status` and keeps invalid rows. Misuse exits 2, and list rows and the task view show both keys.
- AC-4: After the active tasks, the session brief orders ready tasks with `startableTasks`.
- AC-5: The reference and the design document describe both keys and that they are frozen with the contract. They describe the order and `--label`, and that every reader (CI, the hooks' global `ari`) needs this version, with no way back for done tasks. The drift test passes.

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- `domain/contract.ts`, `domain/types.ts` and `domain/next.ts`, plus a new `domain/priority.ts`;
- `commands/task.ts`, `services/workflow.ts`, `services/documents.ts` and `services/hooks/brief.ts`;
- new test files (`priority`, `next-priority`, `task-priority`, `run-priority`, `brief-priority`) and new helpers named `priority*`;
- the docs.

**Leaves alone:**
- the run queue's code, which inherits the order through `startableTasks`;
- parallel worker conflicts;
- the gates, the trust subject and the record format.

The tests that pin today's order, contracts and documents are locked: `next`, `contract`, `task`, `mcp-parity`, `design` and `run-queue`. `workflow.test.ts` pins a list row too. It stays outside the scope and is covered by the full-suite run before `ari done`.

**Shared files.** The `.ari/config.json` change in this branch (the `claude` agent, `routing.default` and `review.agent`) and the `autonomous` pack are a person's decision, recorded in the task's history. They are not part of this design.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **No way back:** once a done contract carries either key, no older ari can read the repository again, because `ari verify` parses every contract. The reference must say "upgrade every copy first, including the global `ari` that the git hooks run".
- **Starvation:** inherited priority can keep a low task waiting while critical work keeps arriving. Ageing is out of scope, because it would make the order depend on the clock.
- **Parallel workers:** a high-priority task can still wait for a conflicting lower one that is already running. The conflict rule does not change.
- **Late changes:** after start, changing a task's priority is a contract change that a person accepts. In practice priority matters only before start, which matches its purpose.
