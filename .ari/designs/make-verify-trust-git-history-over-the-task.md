# Make verify trust git history over the task record

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
`ari verify` is meant to be the check that CI can trust. Today it takes everything it compares against from two files that an agent can rewrite: `.ari/tasks/<id>.json` and `.ari/tasks/<id>.md`. So an agent that can edit files and run git defeats it in every mode:

- **Rewrite after the finish.** After `ari done` and a commit, the agent rewrites the contract (check `run: true`, scope `**`), sets `contractHash` in the record to the hash of the new text, swaps the recorded check commands, deletes `src/done.txt` and changes a file outside the old scope. `ari verify --base <ref>`, `--all` and plain `ari verify` all exit 0:
  - `contractHashProblems` compares the contract with `record.contractHash`, which the agent wrote;
  - `rerun` takes the command from the rewritten contract;
  - `locked` compares HEAD with `record.lockHashes`, which the agent can also rewrite.
- **Delete a done task.** `orphanProblem` returns null when both files are gone, so a done task whose record and contract were deleted, and whose locked file was then changed, disappears from every mode.
- **Unfinished tasks.** An active task with no evidence is reported `ok` with no gates, even when a committed or an uncommitted change lies outside its scope.
- **Local mode.** Plain `ari verify`, which the pre-push hook runs, looks only at the active task and at uncommitted changes, so it never sees what was committed and is about to be pushed.

Who is hurt: every repository that treats `ari verify --base <ref>` as a required CI check, because the check passes forged work.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**Verify today** (`services/verify.ts`, 252 lines):
- `verify(root, mode)` with `VerifyMode` `base | all | local`.
- `selectedIds` picks the tasks:
  - `base` uses a two-dot `git diff base HEAD` over the task files;
  - `all` takes every done record;
  - `local` takes the active task and done tasks with uncommitted changes.
- `verifyTask` returns early with "the task is done but has no stage evidence" for a done record without evidence, then adds `evidenceProblems` (`services/evidence-integrity.ts`) and reproduces checks, invariants, scope and locked from `reproducibleGates`.
- The gate reference comes from `currentGates` (exact, HEAD's pack) in `base` and `local`, and from `finishedGates` in `all` (`services/finished-gates.ts`).

**History helpers:**
- `taskCommits` (`services/task-history.ts`) finds the start commit (the first commit whose record has a `base`) and the finishing commit, today the first one that carries the final evidence's `at`, `stage` and `treeHash`. It recognises one incarnation of a task by `history[0].at`.
- `taskChanges` (`services/task-changes.ts`) computes the window of a task across squash and rebase merges. When the base commit is not in the clone it falls back to the parent of the start commit, and in a shallow clone it reports "the base commit <base> is not in this clone; fetch the full history".

**Records:**
- `domain/record.ts` `amend` re-freezes `contractHash`, `gatesHash`, `lockHashes` and `stageTestHashes`, and may move `base`. It writes them into an `amended` history event whose detail reads `reason (contract X, gates Y, locks <digest>, tests <digest>[, base a -> b])`. `digest` is sha256 of `stableStringify`, and is private today.
- `recordStageSuccess` replaces `stageTestHashes` at every passed stage with the test files in scope at that moment, so `stageTestHashes` changes without an amendment whenever a stage adds a test file.
- Done records still change in exactly three fields:
  - `addNote` and the sleep pass's `markNotesPromoted`/`unmarkNotesPromoted` change `notes`;
  - `withJournalStats` changes `journalStats`;
  - `withKnowledgeUsed` changes `knowledgeUsed`.

**Hashes and checkouts:**
- `startTask` freezes `lockHashes` with `fileHashes(root, contract.lock)`, which reads the working tree. The working tree can differ from the blob in git: `core.autocrlf` and `text eol=` attributes, Git LFS pointers, filter drivers and sparse checkouts all change what `fileHashes` sees, and a CI checkout may convert differently from the developer's.
- `fileHashes` hashes a symlink as `SYMLINK_HASH_PREFIX + sha256(target)` and skips paths reached through a link.

**History shapes in this repository.** A task's base can be missing from a fresh clone: the base of `offer-the-opencode-preset-for-tasks-only` (`0f647552`) is on no ref, because its branch was squash-merged. The squash commit `f270b347` starts and finishes two tasks, so each task's window is the whole squash and each fails the other's files when scopes are checked one task at a time.

**The run queue** rebases a finished task onto the integration branch (`git rebase --onto <old> <fork>`) and then calls `verify(worktree, { kind: "base", ref: old })` in-process. After the rebase, every commit of the task carries whatever configuration other tasks gave the integration branch.

**Callers that pin behaviour:**
- `tests/cli/verify.test.ts`:
  - exact problem texts, including "a done contract must not change", "has a record but no contract" and "but the contract asks for works";
  - `{[id]: []}` for problems plus gate details after squash and rebase merges, a rebase over another task's finish, and a moved base;
  - the shallow-clone detail as the only gate detail;
  - "--all keeps a task that finished before its pack gained a gate; --base does not accept it";
  - the tdd task whose only gate is `scope`.
- `tests/memory/verify.test.ts`:
  - the `--all` gate list `[checks, invariants, scope, locked]`;
  - `changed src/app.txt` when a locked file changed after the finish;
  - the exact text output `FAILED <id>\n  the task is done but has no stage evidence\n` for a done record without evidence;
  - only verdicts for the task whose notes were promoted.
- `tests/cli/memory.test.ts` pins the verify JSON keys to `failed, mode, ref, tasks`.

**Knowledge entries consulted:**
- ari-covers-the-run-loop-task: git stays the source of truth and authority must not move out of git and CI; this design derives the authority from git history rather than from a database or a service.
- no-source-or-test-file-may: verify grows past what one file should hold, so it becomes a directory of modules, and the new tests are split by theme.
- mutation-checks-of-git-or-release: the tests build throwaway repositories, and the unpushed-range test uses a local bare repository, never a network remote.
- a-test-that-fails-once-on: the tests must not depend on timing; they compare git state and messages only, and the shared command results are pinned by a counter file, not by time.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
1. **Harden the record only:** stricter hashing, or a checksum of the whole record.
   - **Cost:** nothing stops an agent that recomputes the checksum. It does not help with deleted records. Rejected.
2. **Derive the authority from git history.** Read the record and contract at the fork (or at the start commit), take the finishing commit from git, compare the locked blobs in git, and read the deletions from the log.
   - **Cost:** more git calls per selected task, mostly one `git log` and a few `git show` per task. Also a split of `verify.ts` into modules, and rules for clones and squashes that do not hold the task's own history.
   - **Strength:** it catches every case above without any secret. What it cannot catch, a forged decision by a person, is left to signed decisions, which a later task adds.
3. **Make CI recompute everything and ignore the record entirely.**
   - **Cost:** approvals, review verdicts and expect-fail stages cannot be recomputed, so the record is still needed for them. The next task covers recomputing more gates and listing what stays on trust.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 2. `services/verify.ts` becomes the directory `services/verify/`; imports of `services/verify` keep working through `index.ts`.

### Modules
- `index.ts`: `verify(root, mode)` and the exported types `VerifyMode`, `VerifyReport`, `TaskVerification` and `GateVerification`, unchanged in shape.
- `selection.ts`: picks the tasks.
- `record-history.ts`: `recordVersions(root, id, range)` returns `{ commit, record }` for every commit in a range that touched `.ari/tasks/<id>.json`, oldest first, where `record` is the parsed record or `null`. Then:
  - `incarnation(versions, created)` keeps only the versions whose `history[0].at` matches;
  - `startOf` returns the first version with a `base`;
  - `finishOf` returns the first version whose `status` is `done`.
  `taskCommits` stays as a thin wrapper and uses `finishOf`, so the finishing commit no longer depends on evidence fields that a later rewrite can change.
- `authority.ts`: `authorityOf(task, context)` and `continuityProblems(authority, head)`.
- `reproduce.ts`: re-running checks and invariants with the shared results, `scope` and `locked`, moved from `verify.ts`.
- `locks.ts`: the lock references.
- `deleted.ts`: deleted and reopened done tasks.
- `local.ts`: the unpushed range of local mode.

`services/repo.ts` gains:
- `mergeBaseOf(root, left, right)`;
- `unpushedRange(root)`: `git rev-list --boundary HEAD --not --remotes`, which returns the unpushed commits and their boundary commits, or null when the repository has no remote-tracking ref;
- `treeBlobs(root, commit, globs)`: `git ls-tree -r -z --full-tree <commit>` filtered by the globs, as `{ path: "<mode> <object id>" }`; gitlinks are skipped;
- `hasCommit` moves here from `task-history.ts` if needed.

`domain/record.ts` exports `frozenDigest(hashes)` (the current `digest`) and `amendedValues(event)`, which parses an `amended` detail into `{ contractHash, gatesHash, locksDigest, testsDigest, base: { from, to } | null }`, or null when it does not parse.

### The range and the authority
**The range in `--base <ref>`:**
- `target = resolveCommit(ref)` and `fork = mergeBaseOf(target, HEAD)`.
- When there is no merge base and the repository is shallow, verify fails with `Exit` tag `VerifyHistoryMissing`: "this shallow clone does not reach the merge base of <ref> and HEAD", hint "Fetch the full history (fetch-depth: 0 with actions/checkout), then run 'ari verify --base <ref>' again". In a complete history it fails with `VerifyNoCommonHistory`: "<ref> and HEAD share no history".
- The selection diff is `git diff --name-only --no-renames -z fork HEAD -- .ari/tasks/*.json .ari/tasks/*.md`, so work that landed on `<ref>` after the fork is not attributed to this branch.

**The authority record A of a selected task.** Let H be the record at HEAD (in local mode, the working tree):
- **Fork.** When the record at `fork` belongs to the same incarnation and its status is `active`, `blocked` or `done`, A is that record and the authority commit is `fork`.
- **Start commit.** Otherwise A is the first version in `fork..HEAD` whose `base` is not null (the start commit), and the authority commit is that commit.
- **`--all`.** The range is the whole history of HEAD, so A is the record at the start commit.
- **Local mode without an unpushed range.** A is the record at HEAD when it is committed, and none otherwise.
- **Not started.** When no version has a base (draft or ready), there is no authority, and only today's checks apply.

**The finishing commit F** is `finishOf` over the same versions: the first commit (of the range, or of the history in `--all`) whose record of this incarnation is `done`. A rewrite that changes the final evidence's `at` or `treeHash` therefore cannot move F. The scope window, the "done records stay done" rule and, in a later task, the coverage of commits all use this F.

**The authoritative frozen values.** Without an amendment after A, they are A's `base`, `contractHash`, `gatesHash` and `lockHashes`. With amendments, they are what the newest `amended` event added after A names in its detail.

**Continuity problems.** Each is a new line in `problems`:
- `H.history` must start with `A.history`, compared field by field: "the record rewrote history that <short A commit> already held".
- **Frozen fields.** For each of `base`, `contractHash`, `gatesHash` and `lockHashes`:
  - without amendments, H must equal A: "the record changed <field> after <short A commit> without an accepted change";
  - with amendments, H must equal what the newest amendment's detail names, comparing `frozenDigest` for locks: "the record's <field> differs from its newest accepted change".
  - `stageTestHashes` is not compared: every passed stage re-freezes it. What it protects, the `tests-unchanged` gate, is listed as attested by the next task.
- **The authority's own contract.** `hashContract(contract at the authority commit)` must equal `A.contractHash`: "the contract at <short> does not match the hash that its record froze".
- **The contract at HEAD.** `hashContract(contract at HEAD)` must equal the authoritative frozen contract hash, not `H.contractHash`, so a record re-hashed to a rewritten contract still fails:
  - for a done task, the existing message: "the contract changed after the start or the last accepted change froze it; a done contract must not change";
  - for an unfinished task: "the contract changed after the start and no accepted change froze it; a person accepts it with 'ari approve <id> --contract --reason <text>'".
  The frozen-field line for `contractHash` is added as well when H's hash also differs.
- **Done records stay done.** When the task was done at the fork, or reached done at F, H must equal the record at the fork (or at F) after removing `notes`, `journalStats` and `knowledgeUsed`: "the record changed after the task finished in <short F>: <comma-separated top-level fields>; a done record changes only in notes, journalStats and knowledgeUsed".
- **A done record without evidence** keeps today's single problem, "the task is done but has no stage evidence", and nothing else, because the memory test pins its exact text output.

**Gates.** The gates hash is not recomputed from any tree. After the run queue's rebase, or a rebase onto upstream work, every commit of a task carries other tasks' configuration, so a hash computed from F or HEAD would fail honest tasks, and the hash adds no protection on its own: a pack or configuration changed in the branch is visible as a configuration change, and the evidence is still compared with the structure of the reference pack. So:
- the frozen-field rule above pins `gatesHash` to the authority or an accepted amendment;
- the reference pack stays `currentGates` (HEAD's pack, exact) in `--base` and local mode, and `finishedGates` in `--all`, so the locked test whose pack gained a gate after the finish keeps failing in `--base` and passing in `--all`.

### The authoritative contract and the re-runs
**Which contract to re-run from.** When the contract at HEAD hashes to the authoritative frozen hash, it is authoritative. Otherwise the contract at the authority commit is used, so a contract rewritten to `run: true` never decides the result.

**Checks.** `reproduce.ts` re-runs:
- every check that a passed stage recorded with `expect: pass`, with the expectation of the last stage that ran it;
- for an unfinished task, only checks whose last expectation is `pass`, as today.

**Shared results.** Within one call of `verify`, a command with the same `run` text, expectation and timeout runs once in the root; every later task that names it reuses the `CheckEvidence`. The gate details stay what each task would have reported. On a branch of several tasks, `bun check` or a shared test suite then runs once rather than once per task.

**Locked** (`locks.ts`). The reference depends on what git can provide:
- **`--base` and `--all`, base in the clone, no accepted amendment:** `treeBlobs(A.base, lock)` against `treeBlobs(HEAD, lock)`. Both sides are git objects, so no filter, LFS smudge or line-ending conversion runs, and a sparse checkout does not matter. A rewritten `lockHashes` in the record cannot hide a changed blob.
- **After an accepted amendment:** the working tree with `fileHashes` against the lock hashes that the newest amendment froze, which `amend` took from the working tree too. Amendments stay on trust until a later task signs them.
- **Local mode:** the working tree against the lock hashes of the authority record or of the newest amendment.
- **Base not in the clone:** HEAD's working tree against the authority record's lock hashes, as today but with A in place of H. The next task lists this as attested.

The details keep the format `changed <path>` / `added <path>` / `deleted <path>`, so `changed src/app.txt` in the memory test is unchanged.

**Scope of a commit that finishes several tasks.** When a task's window is a single commit that is also the start and finishing commit of other tasks (a squash merge of several tasks), its paths are checked against the union of those tasks' authoritative scopes. The tasks are found from the records that commit changed, so they need not all be selected. A path outside the union is reported for each of them.

### Done tasks with notes only
When a task was done at the fork, its contract is unchanged, and its record changed in the range only in `notes`, `journalStats` and `knowledgeUsed`, verify runs the continuity checks only: the entry is `ok` with no gates, and none of its commands runs. A sleep pass that promotes notes on many old tasks then costs nothing, and a check that a later task renamed cannot fail an old task in an unrelated pull request. `ari verify --all` still re-runs everything.

### Deleted or reopened done tasks (`deleted.ts`)
- **`--base`:** the selection adds:
  - ids whose record was done at `fork` and is missing at HEAD (`deleted`) or no longer done (`reopened`);
  - every record deleted in a commit of `fork..HEAD` whose last version before the deletion was done, from `git log --diff-filter=D --no-renames --name-only -z --format=%x00%H fork..HEAD -- .ari/tasks/*.json`.
- **`--all`:** the same log over the whole history of HEAD. A deleted done incarnation counts unless HEAD holds the same incarnation (`history[0].at`) with status `done`, so a record deleted and recreated under the same id still fails.
- **Local:** a record done at HEAD that is deleted, or not done, in the working tree.
- **Problems:**
  - "the record of done task <id> was deleted in <short commit>; a done task stays in .ari/tasks";
  - "task <id> was done at <short commit> but is <status> now; a done task is final".
- **Reporting:** the entry uses `status: "invalid"` and `stage: null`, like an unreadable record today, and joins the task's existing entry when there is one. An unreadable record keeps its single entry and today's problem. `orphanProblem` keeps "has a record but no contract".
- **Uninstall:** the kept item for `.ari/` in `services/uninstall/kept.ts` says that once ari is installed again, `ari verify --all` reports the done tasks that the deleted directory held; `docs/reference.md` says the same under verify and uninstall.

### Unfinished tasks and local mode
**Unfinished tasks.** Every selected task whose status at HEAD is `active` or `blocked` gets:
- its scope recomputed with `taskChanges` (from the base, or the integrated base, to HEAD, plus the working tree in local mode);
- its locked files compared with the reference above, when the contract locks any.

When the last evidence holds those gates, they are reported as gates as today. Otherwise each finding becomes a problem in the same wording ("outside the scope: <path>", "changed <path>"). The tdd test keeps exactly one gate, `scope`.

**Local mode** (`local.ts`). `unpushedRange(root)` decides:
- **Remote-tracking refs exist:** the unpushed commits are `git rev-list HEAD --not --remotes`. The fork is their boundary commit, or `git merge-base --octopus` of the boundary commits when there are several (a branch that merged remote work). Local mode adds the `--base` selection and rules over `fork..HEAD` to its own selection, and applies the working-tree rules above to the active task and to done tasks with uncommitted changes. The first push of a new branch, which has no upstream yet, is covered, and a branch rebased onto newer upstream work does not re-check that work, because the remote-tracking ref of the upstream holds it.
- **No remote-tracking ref, or none that shares history with HEAD** (every existing test): the selection is today's.
- **The report:** `ref` stays null and `mode` stays `local`.

### Callers and documentation
**The run queue.** It keeps calling `verify(worktree, { kind: "base", ref: old })`. The worktree's HEAD is the task rebased onto `old`, so `fork = old`, and no tree-derived gates hash can fail it.

**Documentation:**
- `docs/reference.md` (the verify rows, a new subsection "What verify trusts", and the uninstall kept list) and `docs/design.md` "Verification" describe all of the above, including the cost: `--base` and the pre-push hook re-run the commands of every task changed in the range, once per distinct command.
- The README's CI row gains one sentence and the note that CI needs the full history (`fetch-depth: 0`).
- `SECURITY.md` lists what remains on trust:
  - approvals, answers and accepted changes, until signed;
  - review verdicts;
  - expect-fail checks of earlier stages;
  - the lock hashes of a record whose base is not in the clone.
- `packages/ariadne/AGENTS.md` names `services/verify/` and its modules in the services list.

**Tests.** Every new test sets `ARI_TRUST_CONFIG=1` through the existing helpers and builds its fixture with `perTestRepo`/`seededRepo`. They assert report fields with `toMatchObject` or mapped fields and never `toEqual` on a whole task entry or on the report's key list, because later tasks add fields and keys.
- `tests/cli/verify-forgery.test.ts`:
  - the rewritten contract and record (case A), with the final evidence's `at` and `treeHash` changed too, under `--base <before>`, `--base <finish>` and `--all`;
  - a rewritten `lockHashes` with a changed locked file;
  - a moved `base` without an amendment;
  - rewritten history;
  - an accepted amendment that passes.
- `tests/cli/verify-deleted.test.ts`:
  - case G (lock `config/prod.json`, delete both files, change the locked file) under `--base <finish>`, `--base <before>` and `--all`;
  - a done record deleted and recreated under the same id;
  - a reopened record;
  - a deletion in the working tree.
- `tests/cli/verify-unfinished.test.ts`: an active task with no evidence and a committed or an uncommitted out-of-scope file; an active task with a changed locked file.
- `tests/cli/verify-unpushed.test.ts`, with a local bare repository as `origin`:
  - case A committed after the push of the finish, run as plain `ari verify`;
  - the first push of a branch that has no upstream;
  - a branch rebased onto newer `origin/main` with an old upstream, whose new upstream commits are not re-checked.
- `tests/cli/verify-shapes.test.ts`:
  - a `git clone --single-branch` after a rebase and after a squash, with a lock list: `--all` passes, and a later change to the locked file fails;
  - two tasks squashed into one commit: `--base` and `--all` pass, and a file outside both scopes fails both;
  - a later commit that changes `review.model` and `testGlobs` after a task finished in the range;
  - a tdd task whose start, red stage and finish are separate commits and whose red stage adds a test file;
  - a locked file under `* text eol=crlf`;
  - a done task whose notes were promoted in the range: `ok`, no gates, and a check that appends to a counter file outside the repository never runs;
  - two tasks naming the same check: the counter file gets one line.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: A done task whose contract is rewritten after the finish (its check replaced by 'true', its scope widened to '**'), whose record is re-hashed to that contract with its evidence commands swapped and its final evidence's at and treeHash changed, and whose checked file is deleted in a later commit fails ari verify --base <ref before the task>, ari verify --base <finishing commit>, ari verify --all and plain ari verify in a clone whose remote-tracking refs hold the finishing commit but not the rewrite, each with exit 1, the problem 'the contract changed after the start or the last accepted change froze it; a done contract must not change', the problem 'the record changed after the task finished in <short commit>' naming the changed fields, and a failing checks gate that ran the command of the authoritative contract (test -f src/done.txt), never 'true'
- AC-2: ari verify --base <ref> works on fork..HEAD with fork = git merge-base <ref> HEAD, and fails with Exit tag VerifyHistoryMissing and a hint to fetch the full history when a shallow clone lacks that merge base, or VerifyNoCommonHistory when a complete history has none; for each selected task it takes the authority record from the fork when the task was active, blocked or done there and otherwise from the first commit of the range whose record has a base, takes the finishing commit as the first commit (of the range, or of the history in --all) whose record of the same incarnation is done, and reports a problem for each of: a record whose history does not start with the authority's history; a base, contractHash, gatesHash or lockHashes that differs from the authority's without an amended event added after it whose detail names the new values; a contract at the authority commit whose hash differs from the authority record's; a contract at HEAD whose hash differs from the authoritative frozen hash (the authority's, or the one that the newest accepted amendment names); and a record that was done at the fork or at its finishing commit and changed afterwards in any field but notes, journalStats and knowledgeUsed; stageTestHashes, which every passed stage re-freezes, is not compared with the authority
- AC-3: Checks and invariants are re-run from the authoritative contract (HEAD's when its hash equals the authoritative frozen hash, otherwise the authority commit's), every check that a passed stage expected to pass is re-run with the expectation of the last stage that ran it, and a command with the same text, expectation and timeout runs at most once per verify run, its result serving every task that names it; in --base and --all the locked gate compares the blobs of the locked paths in the base commit's tree with those in HEAD's tree, so no filter or line-ending conversion runs on either side, while after an accepted amendment, in local mode, and when the base commit is not in the clone it compares HEAD's working tree with the lock hashes of the newest amendment or of the authority record; a record whose lockHashes were rewritten to match a changed locked file fails with 'changed <path>'
- AC-4: A task that was done at the fork and whose record is missing or not done at HEAD, a done record deleted in a commit of fork..HEAD (--base) or of the history of HEAD (--all, where an incarnation that is not done at HEAD counts even when a record with the same id exists, and the deletion log runs with renames off), and in local mode a done record deleted or reopened in the working tree each fail with the problem 'the record of done task <id> was deleted in <short commit>; a done task stays in .ari/tasks' or 'task <id> was done at <short commit> but is <status> now; a done task is final', including a task that locked config/prod.json, finished, and then had its contract and record deleted and the locked file changed, under --base <finishing commit>, --base <ref before the task> and --all; the uninstall hint for .ari and docs/reference.md say that deleting .ari/tasks makes ari verify --all report the done tasks it held
- AC-5: Every selected task that is active or blocked has its scope recomputed from its base to HEAD (and to the working tree in local mode), and its locked files compared with the base when its contract locks any, whether or not it has evidence: an active task with no evidence and a committed or an uncommitted change outside its scope makes ari verify exit 1 with 'outside the scope: <path>' among its problems, while an unfinished tdd task whose red stage passed still reports only its scope gate
- AC-6: When the repository has remote-tracking refs, ari verify without --base or --all also verifies, with the rules of --base, every task whose record or contract changed in the commits that no remote-tracking ref holds (git rev-list HEAD --not --remotes), with the fork at the boundary of those commits (the merge base of the boundary commits when there are several); this covers the first push of a branch without an upstream and a branch rebased onto newer upstream work without re-checking that work; without remote-tracking refs it selects what it selects today, and ref stays null
- AC-7: Verify holds where the history of a task differs from the one it was made in: in a clone made with git clone --single-branch after a rebase or a squash, where the base commit is missing, a task with a lock list verifies without an error and fails only on a real change to a locked file; a squash commit that starts and finishes several tasks checks its paths against the union of their authoritative scopes, so two tasks squashed into one commit pass --base and --all while a path outside both fails; a later commit of the range that changes review.model or testGlobs passes --base for a task that finished earlier in the range; a task whose start, first stage and finish are separate commits and whose first stage adds a test file in its scope passes --base; and a locked file under a text eol=crlf attribute that did not change passes --base and --all
- AC-8: A task that was done at the fork, whose contract is unchanged and whose record changed in the range only in notes, journalStats and knowledgeUsed gets only the continuity checks under --base and in local mode: its entry is ok with no gates, and none of its commands runs
- AC-9: Every existing expectation of tests/cli/verify.test.ts, tests/memory/verify.test.ts, the run queue integration and the other callers of ari verify still holds: problem and detail messages, gate lists, the squash, rebase and shallow-clone cases, the pack that gained a gate after the finish and the in-process verify of the run queue
- AC-10: docs/reference.md and docs/design.md describe the fork, where verify takes the authority record, the finishing commit, the contract, the gates and the lock references from, which record fields may change after the finish, deleted and reopened done tasks, the missing-base and squash rules, the shared command results, the unpushed range of local mode and what verify still takes from the record on trust; packages/ariadne/AGENTS.md names the verify modules; the command drift test passes

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- `services/verify.ts`, which moves into `services/verify/`:
  - `index.ts`, `selection.ts`, `record-history.ts`, `authority.ts`, `reproduce.ts`, `locks.ts`, `deleted.ts` and `local.ts`.
- `services/evidence-integrity.ts`: `contractHashProblems` takes the authority.
- `services/finished-gates.ts` and `services/task-history.ts`: `taskCommits` becomes a wrapper over `record-history.ts`.
- `services/task-changes.ts`: it exports the window start for reuse and takes the union of scopes for a commit that finishes several tasks.
- `services/repo.ts`: `mergeBaseOf`, `unpushedRange` and `treeBlobs`.
- `domain/record.ts`: `frozenDigest` and `amendedValues`.
- `services/uninstall/kept.ts`: the hint for `.ari/`.
- `services/run-queue/integrate.ts`: only if a type moves.
- `commands/memory/verify.ts`: rendering of the new problems needs no new field.
- New tests:
  - `tests/cli/verify-forgery.test.ts`, `verify-deleted.test.ts`, `verify-unfinished.test.ts`, `verify-unpushed.test.ts` and `verify-shapes.test.ts`;
  - unit tests for `treeBlobs` and `amendedValues` in `tests/services/repo.test.ts` and `tests/domain/record.test.ts`;
  - shared helpers in `tests/helpers/`.
- Documentation: `docs/reference.md`, `docs/design.md`, `README.md`, `packages/ariadne/AGENTS.md` and `SECURITY.md`.

**Leaves alone:**
- the JSON shape of the report;
- `ari done` and the gates;
- the record schema;
- recomputing artifact, regression, criteria and command gates, and the list of attested gates (the next task);
- coverage of commits outside any task (a later task);
- signatures (a later task).

`tests/cli/verify.test.ts`, `tests/memory/verify.test.ts` and the two run-queue integration tests are locked.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **Agent-written contracts:** a contract that an agent wrote before the start is still the contract. Verify proves that the work matches it, not that it is a good contract; the design review and the pull request review judge that.
- **Lock globs under `.ari`:** a lock glob that matches an uncommitted file under `.ari` at the start (the only dirty paths that `requireCleanTree` allows) is reported as `added <path>` in `--base`, because the base tree does not hold it. The hint says to commit it before starting.
- **Missing bases:** in a clone that lacks a task's base, the locks are compared with the lock hashes of the authority record, which in a squash commit is the record that the squash itself carries. That squash was verified with `--base` while the branch existed, so `--all` on the squashed history is an audit, and the next task lists the case as attested.
- **Cost:** each selected task adds one `git log` over its record and a few `git show` calls. `--all` adds one deletion log over the whole history. Commands run once per distinct command per verify run.
- **Pre-push now does real work:** a branch with unpushed commits makes the pre-push hook re-run the commands of every task those commits changed, which is slower but is what CI will do anyway. Stale remote-tracking refs only widen the range.
- **Locks stay forever:** as today, `--all` fails a done task whose locked file a later task changed. This design keeps that rule, which the memory test pins.
- **Accepted amendments stay on trust:** an agent can forge an `amended` event with matching hashes until decisions are signed. The design names this in `SECURITY.md`, and the signing task closes it.
- **Grandfathered history:** a done record that a previous version of ari let change in other fields (none known; the history of this repository has none) would now fail `--all`. The message names the fields, so a person can see why.
