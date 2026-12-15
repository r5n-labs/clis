# Archive only exact duplicates and hold the knowledge budget

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
**Deduplication archives distinct rules.** The deterministic sleep pass runs automatically: after `ari done`, from the pre-compaction hook, and on stop when `sleepOnStop` is set. Its deduplicate step (`services/sleep.ts` `deduplicate`) treats two active, unprotected entries of the same kind as duplicates when the normalised Levenshtein similarity of their texts is at least `knowledge.duplicateSimilarity` (0.95), and archives the newer one. Similarity of characters is not sameness of meaning. The review's reproduction (`sleep.test.ts`) archives three entries that say something different:
- a gotcha and its negation ("Do not mock the database in integration tests" against "Do mock the database in integration tests");
- the same pattern scoped to two different packages, where scope is ignored;
- a fact about one port archived by the same fact about another.

**Nothing holds the knowledge budget on writes.** `knowledge.maxBytes` is only checked by the pass. Two consequences:
- `ari note --global` checks the size of the entry (`maxEntryBytes`) but not the total, so an agent can push committed knowledge far past the budget.
- When constraints and decisions alone exceed the budget, `enforceBudget` archives every unprotected entry, because no amount of archiving reaches the target. The review's reproduction (`budget.test.ts`) adds three constraint notes past a small budget; the next pass archives every fact and gotcha.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**What exists.**
- `services/sleep.ts`:
  - `runPass` runs `consolidateJournals`, `deduplicate`, `decay` and `enforceBudget` in order on a map of entries, then `candidatesOf`.
  - `PROTECTED_KINDS` (constraint, decision) are never archived automatically.
  - Uses of an archived duplicate are credited to its original through `supersededBy` (`creditedUses`).
- `services/sleep-candidates.ts`:
  - `clusters` joins active entries whose `textSimilarity` is at least `knowledge.mergeSimilarity` (0.75), with union-find;
  - `MergeCluster` is `{ ids, similarity }`.
- `services/sleep-due.ts`: `SleepFacts`/`sleepDue` decide whether a pass is due, with the reason `budget` when `activeBytes > maxBytes`. `tests/memory/sleep-due.test.ts` pins both shapes exactly.
- `services/knowledge.ts`:
  - `addKnowledge` → `createEntry`, which allocates the id and writes the file under `withKnowledgeIdsLock`;
  - `resolveTask` (`workflow.ts`) creates the decision entry of an answer through the same `createEntry`.
- `services/sleep-apply.ts` (proposal apply) and `memory-import/proposal.ts` (import apply) validate a proposal into a list of problems and refuse it whole. The import already checks the local budget (`requireLocalBudget`) but not the committed one.
- `domain/config.ts` validates `duplicateSimilarity` and `mergeSimilarity` (`mergeSimilarity` must not exceed `duplicateSimilarity`). This repository's own `.ari/config.json` sets `duplicateSimilarity`, so the key must stay accepted.

**Pinned behaviour.**
- `tests/memory/sleep.test.ts`:
  - pins that two facts differing only in case and white space are archived (newer one, `supersededBy` the older);
  - pins clusters with `toEqual({ ids, similarity })`;
  - pins the budget test where unprotected facts are archived while a small decision fits.
- `tests/cli/memory.test.ts` pins the JSON keys of `ari memory --sleep`.
- `tests/cli/install-summary.test.ts` and `tests/cli/doctor.test.ts` write entries past a tiny budget with `addEntries` (files, not `ari note`), so a write-time refusal does not affect them.

**Knowledge consulted.** `ari memory --search "sleep duplicate budget"`, `"knowledge budget maxBytes"` and `"file size"`, committed tier:
- no-source-or-test-file-may: `sleep.ts` (about 280 lines) and `sleep-candidates.ts` stay small. The differences logic goes into a new `domain/entry-differences.ts`.
- ari-covers-the-run-loop-task: no daemon and no index. Every check reads `.ari/knowledge/` on demand.
- the-design-gate-checks-structure-only: not relevant to the logic. Reviewers judge this design; the gate only checks its sections.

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

`deduplicate` keeps an entry, unprotected, sorted by age as today. It is a duplicate of an older kept entry exactly when:
- `candidate.kind === entry.kind`;
- `normaliseText(candidate.text) === normaliseText(entry.text)`;
- `sameScope(candidate.scope, entry.scope)`, where `sameScope` compares the sorted, de-duplicated glob lists.

It is archived with `supersededBy` the original. `textSimilarity` is no longer used there. `knowledge.duplicateSimilarity` stays in `AriConfig`, keeps its validation and its relation to `mergeSimilarity`, and no longer changes what the pass archives. The docs mark it as kept for compatibility.

### Differences (`domain/entry-differences.ts`, new, pure)

```ts
export type EntryDifference = "negation" | "numbers" | "scope";
export function entryDifferences(entries: readonly Pick<KnowledgeEntry, "text" | "scope">[]): EntryDifference[];
```

The words are the NFKC, lower-cased text split on `/[^\p{L}\p{N}']+/u`. Each difference is reported when it differs between any two entries of the cluster:
- **`negation`**: the set of negation words. The words are `not`, `no`, `never`, `nor`, `none`, `cannot`, `without`, `avoid`, and any word ending in `n't`; a typographic apostrophe is first folded to `'`.
- **`numbers`**: the sequence of numbers, `/\d+(?:[.,:]\d+)*/g`.
- **`scope`**: the sorted scope set.

The result is in the order negation, numbers, scope.

`sleep-candidates.ts` `clusters` maps each group to `{ ids, similarity, ...(differences.length > 0 ? { differences } : {}) }`, so the pinned clusters without differences keep their exact shape. The rendering in `commands/memory/sleep-render.ts` prints `  merge? a, b (similarity 0.98; differs in negation, numbers)` when differences exist, and keeps the current line otherwise.

### Budget during the pass (`enforceBudget`)

`protectedBytes` is the sum of the active constraint and decision texts. When it exceeds `maxBytes`, the step archives nothing and the pass returns `protectedBytes`. Otherwise it archives by lowest utility until the bytes fit, as today. `SleepReport` and `SleepPreview` gain the optional `protectedBytes?: number`, present only in that case. The text report adds after the `Active knowledge` line:

`Constraints and decisions alone hold N bytes, over the budget, so nothing was archived for it; a person archives one with 'ari memory <id> --archive --force' or raises knowledge.maxBytes`

`SleepFacts` and `sleepDue` keep their shape, and `budget` stays a reason to sleep. `doctor/memory.ts` keeps its check and hint.

### Budget on writes

The rule: at write time, refuse only what the pass cannot repair. The pass can always trim unprotected entries by utility, but it never archives a constraint or a decision. So only protected bytes are checked when an entry is written.

- **`ari note --global`.** `services/knowledge.ts` `createEntry` takes `{ maxBytes: number | null }`. When the draft is a constraint or a decision, inside `withKnowledgeIdsLock` and before the id is allocated, it sums the active committed constraints and decisions (`listKnowledge`) plus the draft. If that exceeds `maxBytes`, it throws:
  - `new Exit("Constraints and decisions would hold N bytes of active text, over knowledge.maxBytes (M)", BUDGET_HINT, 1, { tag: "KnowledgeOverBudget" })`;
  - `BUDGET_HINT` is "Keep the rule as a task note with 'ari note \"<text>\"' so a later sleep proposal can promote it, and ask a person to archive a constraint or decision or to raise knowledge.maxBytes in .ari/config.json".

  The hint never tells an agent to archive entries: `ari memory <id> --archive` has no rehearsal and no utility order, and an agent making room by hand loses knowledge. A fact, pattern or gotcha is accepted whatever the total (`maxEntryBytes` still applies). The next pass archives the least-used, then oldest, unprotected entries until the total fits, so a new entry displaces an older unused one instead of being lost. `addKnowledge` passes `config.knowledge.maxBytes`. `resolveTask` passes `null`, because `ari approve` is people-only and an answer must not fail for the budget; the next pass handles it, or reports `protectedBytes`. Because the sum and the write happen under the same lock, two concurrent constraint notes cannot both fit into the last free bytes.
- **`ari memory --sleep --apply` and `--dry-run`.** `sleep-apply.ts` computes the active protected bytes after the plan, removing the merges' `replace` and the `archive` list and adding the created and promoted constraints and decisions. When that is greater than the protected bytes before it and greater than `maxBytes`, it adds the problem `the proposal would take the active constraints and decisions to N bytes, over knowledge.maxBytes (M)`. A proposal that adds facts, or that shrinks protected bytes that are already over the budget, stays allowed, so a person can always get back under the budget.
- **`ari memory --import --apply` and `--dry-run`.** `memory-import/proposal.ts` adds the committed constraints' and decisions' bytes to the current active committed protected bytes. Over the budget, it adds `the proposal would take the committed constraints and decisions to N bytes, over knowledge.maxBytes (M)`. The existing problem counts in the locked import tests stay, because their fixtures use the default budget.
- **Not refused:**
  - `ari memory <id> --unarchive`;
  - `ari memory --sleep --undo`;
  - `ari memory --import --undo`.

  They return to an earlier state, and the docs say that the next pass enforces the budget.

**Parallel run workers.** Each `ari run` worker checks the budget against its own worktree's `.ari/knowledge/`, so N tasks can each use the same free bytes, constraints included, and the merged branch can exceed the budget. The pass after the run trims unprotected entries or reports `protectedBytes`. The docs say this; preventing it would need the run queue to hold one budget across worktrees, which is recorded as a follow-up for the run-queue area rather than built here.

### Tests

**`tests/memory/sleep-dedup.test.ts`** (new):
- the review's reproduction, asserting the correct outcome: all six entries active after `sleep()`, and three clusters with `differences` `["negation"]`, `["scope"]` and `["numbers"]`;
- an exact pair differing only in case and white space with equal scopes is archived;
- the same pair with scopes in another order is archived;
- the same pair with another kind is not;
- a cluster without differences has no `differences` key;
- the text rendering of a cluster with differences;
- `duplicateSimilarity: 0.5` in the config still archives nothing that is not exact.

**`tests/memory/knowledge-budget.test.ts`** (new):
- the review's budget reproduction: the constraint note that crosses the budget exits 1 with `KnowledgeOverBudget`, the hint names `ari note` and a person, and `.ari/knowledge/` is unchanged; a later pass archives neither fact nor gotcha;
- the at-budget case: after a pass leaves the total within 10 bytes of the budget, a fact note that crosses it exits 0, and the next pass archives the oldest unused fact, not the new one;
- with protected entries written as files past the budget, `sleep()` archives no fact and reports `protectedBytes`, and the text report shows the line;
- an unprotected overflow is still trimmed by utility;
- a sleep proposal that promotes a constraint past the budget lists the problem, one that adds a fact past it applies, and one that shrinks over-budget protected bytes applies;
- an import proposal whose committed constraints cross the budget lists its problem, also with `--dry-run`;
- `ari approve --answer` on a blocked task over the budget succeeds and creates its decision;
- two `ari note --global --kind constraint` processes started together with room for one: exactly one exits 0.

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
- `src/services/knowledge.ts` (`createEntry` budget);
- `src/services/workflow.ts` (one argument in `resolveTask`);
- `src/services/sleep-apply.ts` and `memory-import/proposal.ts` (one problem each);
- `src/commands/memory/sleep-render.ts`;
- the two new tests;
- the docs.

**Leaves alone:**
- `decay`;
- the clustering threshold;
- `SleepFacts`;
- the doctor check;
- the ledger: the next task bounds it and drops no-op entries;
- the local tier's own budget check, which exists already.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **More active entries.** Near-duplicates that the pass used to archive now stay until an agent applies a merge proposal, so active knowledge grows a little faster. The budget step still trims unused facts, and the cluster candidates make the pass due, so `ari memory --sleep` keeps asking for a proposal.
- **A repository whose constraints and decisions fill the budget** refuses every new constraint or decision note until a person archives one or raises the budget. The agent keeps the rule as a task note in the meantime, so it is not lost, and a later proposal can promote it. Facts, patterns and gotchas are still accepted. The doctor already warns about the over-budget state.
- **The total can exceed the budget between a note and the next pass.** The pass runs after every finished task, before compaction and on stop when configured, so the overshoot is short-lived and the context pack has its own token budget meanwhile.
- **Parallel run workers can together exceed the budget** after their branches merge, because each checks its own worktree. The next pass trims or reports `protectedBytes`; a shared budget across worktrees belongs to the run queue and is recorded as a follow-up there.
- **`protectedBytes` keeps the pass due.** While protected entries exceed the budget, the `budget` reason keeps `sleepWhenPending` running passes on stop and pre-compaction. They are cheap and, after the next task, write no ledger entry when nothing changes. A person resolves the state on purpose.
- **Conflict risk.** The previous task changes `sleep-apply.ts` and `createEntry`'s callers. This task depends on it, so it lands on top.
