# Archive only exact duplicates and hold the knowledge budget

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
**Deduplication archives distinct rules.** The deterministic sleep pass runs automatically: after `ari done`, from the pre-compaction hook, and on stop when `sleepOnStop` is set. Its deduplicate step (`services/sleep.ts` `deduplicate`) treats two active, unprotected entries of the same kind as duplicates when the normalised Levenshtein similarity of their texts is at least `knowledge.duplicateSimilarity` (0.95), and archives the newer one. Similarity of characters is not sameness of meaning. The review's reproduction archives three entries that say something different:
- a gotcha and its negation ("do not mock the GitHub API client" archived as a duplicate of "do mock the GitHub API client");
- the same gotcha scoped to two different packages, where scope is ignored;
- a newer fact about port 6543 archived in favour of the stale older one about port 5432.

**Nothing holds the knowledge budget on writes.** `knowledge.maxBytes` is only checked by the pass. Two consequences:
- `ari note --global` checks the size of the entry (`maxEntryBytes`) but not the total, so an agent can push committed knowledge far past the budget.
- When constraints and decisions alone exceed the budget, `enforceBudget` archives every unprotected entry, because no amount of archiving reaches the target. The review's reproduction (`maxBytes` 2000) accepts three 900-byte constraint notes; the next pass archives every fact and gotcha and still reports `activeBytes 2739`, `maxBytes 2000`.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**What exists (after the two privacy tasks that this one builds on).**
- `services/sleep.ts`:
  - `runPass` runs `consolidateJournals`, `deduplicate`, `decay` and `enforceBudget` in order on a map of entries, then `candidatesOf`. `sleep()` spreads the pass into `SleepReport`; `previewSleep` into `SleepPreview` (`Omit<SleepReport, "ledger">` plus `dryRun` and `changes`).
  - `PROTECTED_KINDS` (constraint, decision) and `isProtected` live in `services/knowledge.ts`; the pass never archives them.
  - Uses of an archived duplicate are credited to its original through `supersededBy` (`sleep-usage.ts` `creditedUses`).
- `services/sleep-candidates.ts`:
  - `clusters` joins active entries whose `textSimilarity` is at least `knowledge.mergeSimilarity` (0.75), with union-find;
  - `MergeCluster` is `{ ids, similarity }`.
- `services/sleep-due.ts`: `SleepFacts`/`sleepDue` decide whether a pass is due, with the reason `budget` when `activeBytes > maxBytes`. `tests/memory/sleep-due.test.ts` pins both shapes exactly.
- `services/knowledge.ts`:
  - `addKnowledge` (from `addGlobalNote`) → `createEntry(root, state, draft, origin, guard)`, which takes `withKnowledgeIdsLock`, then runs the `EntryGuard` from `privacy-guard.ts` `withCommittable` (it takes the local lock and refuses local copies and private data), then allocates the id and writes the file;
  - `resolveTask` (`workflow.ts`) creates the decision entry of an answer through the same `createEntry`, with its own guard, inside `updateRecord`.
- `services/sleep-apply.ts` (proposal apply) runs `check` under `withKnowledgeIdsLock` and the local lock: `proposalProblems` and `committedTextProblems` (`sleep-proposal.ts`) collect problems and refuse the proposal whole. `previewProposal` (`--dry-run`) runs the same `check`.
- `services/memory-import/proposal.ts` `proposalProblems(proposal, facts)` gets `facts.committed` (every committed entry) and `facts.maxBytes`; `apply.ts` runs it under the import, ids and local locks. It already checks the local budget but not the committed one.
- `domain/config.ts` validates `duplicateSimilarity` and `mergeSimilarity` (`mergeSimilarity` must not exceed `duplicateSimilarity`). This repository's own `.ari/config.json` sets `duplicateSimilarity`, so the key must stay accepted.

**Pinned behaviour.**
- `tests/memory/sleep.test.ts` (locked):
  - two facts differing only in case and white space are archived (newer one, `supersededBy` the older), and two constraints never are;
  - clusters are compared with `toEqual({ ids, similarity })`: a fact and a pattern with the same text, and two constraints that differ in the last character; neither pair differs in negation, numbers or scope, so neither gains a key;
  - the budget test, where unprotected facts are archived by utility while a small decision fits.
- `sleep-undo`, `sleep-dry-run`, `sleep-ledger`, `sleep-rehearsal` and `tests/cli/workflow.test.ts` archive pairs that differ only in case, white space or line endings, with equal (empty) scopes.
- `tests/cli/memory.test.ts` pins the JSON keys of `ari memory --sleep` and `--dry-run`.
- `tests/cli/install-summary.test.ts` and `tests/cli/doctor.test.ts` write entries past a tiny budget with `addEntries` (files, not `ari note`), so a write-time refusal does not affect them. `tests/memory/note.test.ts` sets `maxBytes` 100 but writes only facts.
- `tests/cli/import-apply.test.ts` sets `maxBytes` 40 for a committed fact and a local entry; neither is protected.

**Knowledge consulted.** `ari memory --search "sleep duplicate budget"`, `"knowledge budget maxBytes"` and `"file size"`, committed tier:
- no-source-or-test-file-may: `sleep.ts` (229 lines) and `sleep-candidates.ts` stay small. The differences logic goes into a new `domain/entry-differences.ts`.
- ari-covers-the-run-loop-task: no daemon and no index. Every check reads `.ari/knowledge/` on demand.
- the-design-gate-checks-structure-only: the gate only checks this design's sections; reviewers judge the content.

No committed entry covers sleep or the budget yet.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
**Deduplication.**
1. **Keep fuzzy archiving, add guards** (same scope, same negations, same numbers).
   - **Cost:** every guard is another heuristic. Synonyms, swapped names ("prefer A over B" against "prefer B over A") or one changed identifier still pass. An automatic, unattended archive of a rule is the one place where a false positive costs most.
2. **Archive automatically only exact duplicates** (same kind, normalised text and scope). Near-duplicates become merge candidates that an agent resolves with a proposal the rehearsal checks.
   - **Cost:** near-duplicates such as a changed full stop stay active until a proposal merges them.
   - **Benefit:** the pass never loses meaning.
3. **Drop automatic deduplication.**
   - **Cost:** exact copies (two agents noting the same fact) pile up and waste budget.

**Budget.**
1. **Refuse every write that takes the total past the budget.**
   - **Cost:** the pass trims to at most `maxBytes`, so a repository that reached the budget sits just under it after every pass. From then on almost every new note is refused, the agent either drops the rule or archives some fact by hand to make room, and the utility-ordered displacement the pass was built for never happens. A person's answer could be refused too.
2. **Refuse only what the pass cannot repair: a constraint or decision that takes the protected bytes past the budget. Accept every other entry and let the next pass trim by utility. Stop the pass from archiving for an unreachable budget.**
   - **Cost:** the total can sit above the budget between a note and the next pass, which runs after every finished task, on stop when configured and before compaction.
   - **Benefit:** no rule is lost at write time, and the budget is held by the step that knows each entry's use.
3. **Only fix the pass.**
   - **Cost:** agents still fill the budget with constraint notes. Facts disappear in the next pass whenever the total fits only without them.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Deduplication option 2, budget option 2. The automatic pass runs without anyone watching, so it may only do what is safe without judgement. Everything else goes through a proposal, which the rehearsal checks and the undo can reverse. For the budget, the step that knows each entry's use (the pass) decides what leaves, and a write is refused only when that step could never make room.

### Deduplication (`services/sleep.ts`)

`deduplicate` walks the active, unprotected entries sorted by age as today. An entry is a duplicate of an older kept entry exactly when:
- `candidate.kind === entry.kind`;
- `normaliseText(candidate.text) === normaliseText(entry.text)` (NFC, lower case, collapsed white space);
- `sameScope(candidate.scope, entry.scope)`, which compares the sorted, de-duplicated glob lists.

It is archived with `supersededBy` the original, so `creditedUses` keeps crediting its uses to the original. `textSimilarity` is no longer used there (the clusters still use it), and `deduplicate` loses its `config` parameter. `knowledge.duplicateSimilarity` stays in `AriConfig`, keeps its validation and its relation to `mergeSimilarity`, and no longer changes what the pass archives. The docs mark it as kept for compatibility.

### Differences (`domain/entry-differences.ts`, new, pure)

```ts
export type EntryDifference = "negation" | "numbers" | "scope";
export function entryDifferences(entries: readonly Pick<KnowledgeEntry, "text" | "scope">[]): EntryDifference[];
```

The text is NFKC-normalised and lower-cased, and the typographic apostrophes (U+2018, U+2019, U+02BC) are folded to `'`. A difference is reported when its value is not the same for every entry of the cluster:
- **`negation`**: the sorted list of negation words, so a repeated negation counts too. The words come from splitting the text on `/[^\p{L}\p{N}']+/u`; a negation word is `not`, `no`, `never`, `nor`, `none`, `cannot`, `without`, `avoid`, or any word ending in `n't`. `cannot` and a word ending in `n't` are listed as the `not` they contract, so "do not" and "don't", or "cannot" and "can't", agree, while "never" against "not" still differs.
- **`numbers`**: the sequence of numbers, `/\d+(?:[.,:]\d+)*/g`, so `1.4.` and `1.4` are the same number and `5432` and `6543` are not.
- **`scope`**: the sorted, de-duplicated scope globs.

The result is in the order negation, numbers, scope.

`sleep-candidates.ts` `clusters` maps each group to `{ ids, similarity, ...(differences.length > 0 ? { differences } : {}) }`, so the pinned clusters without differences keep their exact shape. `MergeCluster` gains `differences?: EntryDifference[]`. The rendering in `commands/memory/sleep-render.ts` prints `  merge? a, b (similarity 0.98; differs in negation, numbers)` when differences exist, and keeps the current line otherwise.

### Budget during the pass (`enforceBudget`)

`protectedBytes(entries)` (new, exported from `services/knowledge.ts` next to `isProtected`) is the UTF-8 byte sum of the active constraint and decision texts; every budget check below uses it. In `enforceBudget`, when it exceeds `maxBytes`, the step archives nothing and returns that number. Otherwise it archives by lowest utility, then age, until the bytes fit, as today. `SleepReport` (and so `SleepPreview`) gains the optional `protectedBytes?: number`, present only in that case; the other keys stay. The text report adds after the `Active knowledge` line:

`Constraints and decisions alone hold N bytes, over knowledge.maxBytes (M), so the pass archived nothing for the budget; a person archives a constraint or decision, or raises knowledge.maxBytes`

The line names no command: agents read this report after `ari done`, and choosing which rule to retire is a person's decision, as in the write-time hint below.

`SleepFacts` and `sleepDue` keep their shape, and `budget` stays a reason to sleep. `doctor/memory.ts` keeps its check and its `ari memory --sleep` hint, except when the active knowledge is over the budget and `protectedBytes(listKnowledge(root))` alone exceeds it: another pass would archive nothing, so the `knowledge size` warning names those bytes and its hint is the person-facing "A person archives a constraint or decision, or raises knowledge.maxBytes in .ari/config.json". The doctor reads the entries a second time only in that over-budget case.

### Budget on writes

The rule: at write time, refuse only what the pass cannot repair. The pass can always trim unprotected entries by utility, but it never archives a constraint or a decision. So only protected bytes are checked when an entry is written.

- **`ari note --global`.** `createEntry`'s fifth parameter becomes `{ guard?: EntryGuard; budget: KnowledgeBudget | null }`, with `KnowledgeBudget = { maxBytes: number; hint: string }`, required so that each caller decides about the budget. When `budget` is set and the draft is a constraint or a decision, inside `withKnowledgeIdsLock` and the guard (so a privacy refusal still comes first) and before the id is allocated, it sums `protectedBytes(listKnowledge(root))` plus the draft. If that exceeds `maxBytes`, it throws and writes nothing:
  - `new Exit("Constraints and decisions would hold N bytes of active text, over knowledge.maxBytes (M)", budget.hint, 1, { tag: "KnowledgeOverBudget" })`;
  - inside a task (the entry's sources, which `addGlobalNote` takes from the active task, are not empty) the hint is `TASK_NOTE_HINT`: "Keep the rule as a task note with 'ari note \"<text>\"' so a later sleep proposal can promote it, and ask a person to archive a constraint or decision or to raise knowledge.maxBytes in .ari/config.json";
  - with no active task, `ari note "<text>"` would fail for want of a task, so the hint is `NO_TASK_HINT`: "No task is active, so ask a person to archive a constraint or decision or to raise knowledge.maxBytes in .ari/config.json; inside a task, keep the rule as a task note with 'ari note \"<text>\"' so a later sleep proposal can promote it". Both name the task note and the person.

  The hint never tells an agent to archive entries: `ari memory <id> --archive` has no rehearsal and no utility order, and an agent making room by hand loses knowledge. A fact, pattern or gotcha is accepted whatever the total (`maxEntryBytes` still applies). The next pass archives the least-used, then oldest, unprotected entries until the total fits, so a new entry displaces an older unused one instead of being lost. `addKnowledge` passes `config.knowledge.maxBytes` with the hint for its sources. `resolveTask` passes `null`, because `ari approve` is people-only and an answer must not fail for the budget; the next pass handles it, or reports `protectedBytes`. Because the sum and the write happen under the same ids lock, two concurrent constraint notes cannot both fit into the last free bytes.
- **`ari memory --sleep --apply` and `--dry-run`.** `sleep-proposal.ts` gains `budgetProblems(proposal, entries, maxBytes)`, which `check` in `sleep-apply.ts` adds after the privacy problems, under the same ids lock. It takes the active protected bytes before the proposal, subtracts the active constraints and decisions that the merges' `replace` and the `archive` list retire (each once; retiring them needs `--force`), and adds the merged and promoted entries of kind constraint or decision. When the result is greater than the protected bytes before it and greater than `maxBytes`, it returns the problem `the proposal would take the active constraints and decisions to N bytes, over knowledge.maxBytes (M)`. A proposal that adds facts, or that shrinks protected bytes that are already over the budget, stays allowed, so a person can always get back under the budget.
- **`ari memory --import --apply` and `--dry-run`.** `memory-import/proposal.ts` `proposalProblems` adds the bytes of the proposal's committed (`local: false`) constraints and decisions to `protectedBytes(facts.committed)`. When it adds any and the sum exceeds `facts.maxBytes`, it adds `the proposal would take the committed constraints and decisions to N bytes, over knowledge.maxBytes (M)`. The problem counts in the locked import tests stay, because their fixtures add no protected entry past a small budget.
- **Not refused:**
  - `ari approve <id> --answer` (a person's decision);
  - `ari memory <id> --unarchive`;
  - `ari memory --sleep --undo`;
  - `ari memory --import --undo`.

  The last three return to an earlier state, and the docs say that the next pass trims the unprotected entries or reports `protectedBytes`.

**Parallel run workers.** Each `ari run` worker checks the budget against its own worktree's `.ari/knowledge/`, so N tasks can each use the same free bytes, constraints included, and the merged branch can exceed the budget. The pass after the run trims unprotected entries or reports `protectedBytes`. The docs say this; preventing it would need the run queue to hold one budget across worktrees, which is recorded as a follow-up for the run-queue area rather than built here.

### Tests

**`tests/memory/sleep-dedup.test.ts`** (new):
- the review's reproduction, asserting the correct outcome: all six entries active after `ari memory --sleep`, nothing archived, and three clusters with `differences` `["negation"]` (the mock pair), `["numbers"]` (the port pair) and `["scope"]` (the scoped pair);
- an exact pair differing only in case and white space with equal scopes is archived, newer `supersededBy` older;
- the same pair with the same globs in another order is archived;
- the same pair with another kind is not, and neither is a constraint pair;
- a cluster without differences has no `differences` key;
- `entryDifferences` on typographic `don’t`, `cannot`, a repeated `not`, and a three-entry cluster;
- `do not` against `don't` and `cannot` against `can’t` name no difference, while `never` against `do not` names `negation`;
- the text rendering of a cluster with differences;
- `{ duplicateSimilarity: 0.5, mergeSimilarity: 0.5 }` in the config (both lowered, because `mergeSimilarity` must not exceed `duplicateSimilarity`) still archives nothing that is not exact.

**`tests/memory/knowledge-budget.test.ts`** (new):
- the review's budget reproduction: the constraint note that crosses the budget exits 1 with `KnowledgeOverBudget`, the message and a hint that names `ari note` and a person, and `.ari/knowledge/` is unchanged; a later pass archives neither the fact nor the gotcha;
- a decision note is refused the same way;
- the at-budget case: after a pass leaves the total within 10 bytes of the budget, a fact note that crosses it exits 0, and the next pass archives the oldest unused fact, not the new one; the oldest fact is larger than the overshoot, so the pass archives exactly that one entry;
- with protected entries written as files past the budget, `ari memory --sleep` archives no fact and reports `protectedBytes`, and the text report shows the line;
- an unprotected overflow is still trimmed by utility, and its report has no `protectedBytes`;
- a sleep proposal that promotes a constraint past the budget lists the problem (also with `--dry-run`), one that adds a fact past it applies, and one that shrinks over-budget protected bytes applies;
- an import proposal whose committed constraints cross the budget lists its problem, also with `--dry-run`;
- the hint outside a task says that no task is active and asks a person first; inside a started task it is the task-note hint, and the `ari note` it names succeeds;
- `ari approve <id> --answer` on a blocked task over the budget succeeds and creates its decision;
- two `ari note --global --kind constraint` processes started together with room for one: exactly one exits 0;
- a constraint note over the budget, run while the test itself holds the knowledge ids lock, waits for the lock and fails with the lock's timeout, never with `KnowledgeOverBudget`, so a check made before the lock is caught every time rather than by the chance of a race; run again without the lock, it is refused for the budget;
- `ari doctor` with a constraint alone over the budget warns with its bytes and the person-facing hint.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: The pass archives a duplicate only when an older active entry has the same kind, normalised text and scope set. It never archives protected kinds and still credits uses. The review's negation, scope and port pairs stay active as clusters, and the case and white-space pair is archived as before.
- AC-2: Clusters carry `differences` (negation, numbers, scope) only when there are any, and the text report prints them. `duplicateSimilarity` stays accepted and validated but archives nothing, and the docs say so.
- AC-3: When protected entries alone exceed the budget the pass archives nothing for it and reports `protectedBytes`, with a line saying a person archives one or raises the budget; otherwise it trims by utility, then age. The report keys, `SleepFacts` and `sleepDue` are unchanged.
- AC-4: Only what the pass cannot repair is refused: a constraint or decision note that takes the protected bytes past the budget exits 1 with `KnowledgeOverBudget` under the ids lock, writes nothing, and its hint says to keep the rule as a task note and ask a person. Other kinds are accepted and the next pass trims the least-used. Sleep and import proposals that grow protected bytes past it list a problem, answers are never refused, the review's constraint notes are refused at the crossing, and a fact at the budget displaces an older unused one at the next pass.
- AC-5: `docs/design.md`, `docs/reference.md` and `README.md` describe exact-duplicate archiving, differences, the write-time budget for protected kinds and its exemption, the trimming of other kinds, `protectedBytes`, and the budget across parallel run workers. The drift test passes.

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- `src/services/sleep.ts` (`deduplicate`, `enforceBudget`, report type);
- `src/services/sleep-candidates.ts` (`differences`);
- `src/domain/entry-differences.ts` (new);
- `src/services/knowledge.ts` (`protectedBytes`, `createEntry` options and budget);
- `src/services/workflow.ts` (the options of `createEntry` in `resolveTask`);
- `src/services/sleep-proposal.ts` and `src/services/sleep-apply.ts` (one problem);
- `src/services/memory-import/proposal.ts` (one problem);
- `src/commands/memory/sleep-render.ts`;
- `src/services/doctor/memory.ts` (the `knowledge size` warning when constraints and decisions alone exceed the budget);
- the two new tests;
- `docs/design.md`, `docs/reference.md`, `README.md`.

**Leaves alone:**
- `decay`;
- the clustering threshold;
- `SleepFacts` and `sleepDue`;
- the doctor's other checks, and its `sleep` check;
- the text of `ari done` (`commands/gates.ts`, `services/run-loop.ts`, outside this task's scope), which does not print the sleep report; `ari memory --sleep` and `ari doctor` carry `protectedBytes`;
- the ledger: the next task bounds it and drops no-op entries;
- the local tier's own budget check, which exists already;
- the run queue (the shared budget across workers is a follow-up there).

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **More active entries.** Near-duplicates that the pass used to archive now stay until an agent applies a merge proposal, so active knowledge grows a little faster. The budget step still trims unused facts, and the cluster candidates make the pass due, so `ari memory --sleep` keeps asking for a proposal.
- **Differences are hints, not proof.** "Do A, not B" against "Do B, not A" has the same negation words and numbers, so no difference is named; the pair is still a merge candidate and is never archived automatically.
- **A repository whose constraints and decisions fill the budget** refuses every new constraint or decision note until a person archives one or raises the budget. The agent keeps the rule as a task note in the meantime, so it is not lost, and a later proposal can promote it once there is room. Facts, patterns and gotchas are still accepted. The doctor warns about the over-budget state and names the protected bytes.
- **The budget step changes at the budget's edge.** Constraints and decisions may fill the budget exactly, and the next pass then archives every fact, pattern and gotcha to fit; one byte more and the pass archives nothing for the budget, while facts are still accepted, until a person acts on `protectedBytes`. The contract's thresholds (refuse a protected write only past the budget; archive nothing once protected entries alone exceed it) fix this. Keeping headroom for unprotected knowledge (for example a separate limit for constraints and decisions), or still trimming unprotected entries to a bounded remainder, would need a contract change that a person approves; it is recorded as a follow-up.
- **The total can exceed the budget between a note and the next pass.** The pass runs after every finished task, before compaction and on stop when configured, so the overshoot is short-lived and the context pack has its own token budget meanwhile.
- **Parallel run workers can together exceed the budget** after their branches merge, because each checks its own worktree. The next pass trims or reports `protectedBytes`; a shared budget across worktrees belongs to the run queue and is recorded as a follow-up there.
- **`protectedBytes` keeps the pass due.** While protected entries exceed the budget, the `budget` reason keeps `sleepWhenPending` running passes on stop and pre-compaction. They are cheap and, after the next task, write no ledger entry when nothing changes. A person resolves the state on purpose.
- **Conflict risk.** The privacy tasks changed `createEntry`'s callers and `sleep-apply.ts`; this task is built on top of them.
