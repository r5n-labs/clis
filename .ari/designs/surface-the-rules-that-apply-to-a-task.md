# Surface the rules that apply to a task's scope

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
The context pack is the only place where an agent working on a task meets the project's constraints and decisions (`ari context`, the session-start hook and `ari run`'s prompt all use it). Four defects hide the rules that matter most.

**Overlap fails for paths that do not exist yet.** `domain/entry-filter.ts` `scopesOverlap` treats two glob lists as overlapping when:
- one glob equals the other;
- one glob, read as a path, matches the other;
- or some file that git lists matches both.

A task that creates a new directory has no files there yet. So its scope `src/feature/**` does not overlap a constraint scoped to `src/**/*.ts`: neither string matches the other as a path, and no file exists. The review's reproduction (`scope.test.ts`) shows an empty rules section, while `ari memory --path src/feature/index.ts` finds the rule.

**Ranking keeps noise and drops scoped rules.** `ruleCandidates` sorts by kind only (constraint, then decision, then insertion order), and `fillSections` drops what does not fit. With 30 unscoped rules and one rule scoped to the task's files, the review's reproduction (`context.test.ts`) leaves out 8 rules, including the scoped constraint, and keeps 23 global ones. Which unscoped rules survive depends on their ids, not on the task.

**The knowledge section has no relevance floor.** It ranks every other entry by BM25 over the whole task text. `domain/bm25.ts` has no stop list and its IDF is always positive, so any shared function word scores. Checked with `rankBm25` against the task "Add a feature module / Create the feature module in src/feature. / The module exports a function": "The docs site build breaks when a heading has no text." and "Terraform state lives in a bucket; never edit it by hand." both score 1.33, and only "Bananas ripen faster near apples." scores 0. So a gotcha scoped to another part of the tree takes budget as soon as it contains "the".

**The footer gives counts only.** "_Omitted to fit the budget of N tokens: 8 constraint or decision entries._" does not say which, so an agent cannot fetch the one it needs.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**What exists.**
- `services/context.ts` (331 lines):
  - `assemble` fills sections in order (task, contract, failure, rules, notes, knowledge, journal) up to `budget × 4` bytes, reserving room for the footer computed from all candidates. The task header and the contract fields are always included; only the contract body is shortened. So `ari context --budget 1` returns the task and contract sections, well over one token, and `tests/memory/context.test.ts` pins that minimal pack;
  - `relevantRules` uses `isProtected` and `scopesOverlap`;
  - `knowledgeCandidates` uses `rankBm25` over the non-rule entries, with the title, body and criteria as the query;
  - `footer` counts omissions per section;
  - `ContextOmission` is `{ section, count }`.
- `domain/entry-filter.ts`: `scopesOverlap(left, right, files)`, shared by:
  - the pack;
  - `filterEntries` (`--path` for `ari memory`, the browser);
  - `sleep-candidates.ts` `decisionOverlaps`.
- `domain/glob.ts`:
  - `matchesAny(path, globs)` with cached `Bun.Glob`;
  - `globProblem`, which forbids negation, absolute paths, `./` and `..`, and accepts Bun's extglobs (`@(a|b)`, `!(x)`, `*(a|b)`, `+(…)`, `?(…)`), which Bun 1.4.5 matches (verified: `src/app/x.ts` matches both `src/@(app|lib)/*.ts` and `src/app/**/*.ts`; `src/feature/index.ts` matches both `src/!(legacy)/index.ts` and `src/feature/*.ts`; `src/b.ts` matches both `src/*(a|b).ts` and `src/*b.ts`);
  - escapes with a backslash.
- `domain/bm25.ts`: `tokenize` (NFC, lower case, letters and digits) and `rankBm25(query, documents)`. `ari memory --search` uses it and stays as it is.
- `hooks/brief.ts` shows only unscoped rules and is not affected.

**Pinned behaviour.**
- `tests/memory/context.test.ts` pins:
  - the first three knowledge ids (`rule-in`, `global-decision`, `greeting-fact`);
  - the sorted list, which includes `rule-out`, a constraint scoped to `docs/**` that shares no content word with the task: it shows the noise this task removes, and is the one line this task changes;
  - the minimal pack's sections (task and contract) and its omitted sections in order.
- `tests/cli/memory-filters.test.ts` pins the `--path` cases; none of its negative cases overlaps under the new rule.
- `tests/memory/sleep.test.ts` pins one overlapping decision pair (`src/app/**` and `src/**`) and that `docs/**` overlaps neither.
- `tests/cli/mcp-parity.test.ts` pins the top-level keys of the pack.

**Knowledge consulted.** `ari memory --search "context pack rules scope"`, `"glob overlap"` and `"file size"`, committed tier:
- no-source-or-test-file-may: `context.ts` stays under the limit. Overlap and ranking go into `domain/scope-overlap.ts`, content terms into `domain/content-terms.ts`, and the footer helper may move to `services/context-footer.ts`.
- ari-covers-the-run-loop-task: the pack is computed on demand from files, with no index.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
**Overlap.**
1. **Segment-wise may-overlap check.** `**` stands for any number of segments; literal segments are matched against pattern segments; two pattern segments are compatible unless their literal parts contradict; a segment whose syntax the check does not model (an extglob) meets anything.
   - **Cost:** about 100 lines of pure code.
   - **Precision:** it over-approximates. Two patterns such as `a*b` and `c*d` in one segment are judged by prefix and suffix only, and an extglob segment meets every segment. The rule is shown when in doubt, which is the safe side for rules.
2. **Exact intersection of glob languages** (convert to regular expressions and intersect automata).
   - **Cost:** far more code for a precision nobody needs here, and every extglob form to model.
3. **Match the globs against the paths the task will create.**
   - **Cost:** ari does not know them before the change exists.

**Ranking.**
1. **Specificity tiers first, then kind, then literal prefix, then relevance to the task, then id.**
   - **Cost:** under pressure an unscoped constraint can be left out before a scoped decision. The footer names it, so it is one `ari memory <id>` away, and the relevance tiebreak keeps the unscoped rules that speak to the task.
2. **Kind first, then specificity.**
   - **Cost:** a scoped decision still loses to every unscoped constraint, which is the reproduction's failure in another form.
3. **A separate budget share for scoped rules.**
   - **Cost:** a new knob, and still order-dependent.

**Relevance.**
1. **Content terms**: tokens of at least 3 characters outside a small fixed stop list. An out-of-scope scoped entry that shares none is dropped, and BM25 over the content terms ranks the rest.
   - **Cost:** a stop list to keep, about 60 words of English.
2. **A score floor on today's BM25.**
   - **Cost:** no floor works: shared function words give every entry a positive score, so a floor either keeps the noise or drops short relevant entries.
3. **Drop every out-of-scope scoped entry.**
   - **Cost:** an entry whose text speaks to the task but whose scope was written narrowly is lost.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Overlap option 1, ranking option 1 and relevance option 1. Together they put the rules that name the task's files first, never hide a rule for lack of files, keep the relevant unscoped rules, and tell the agent what it did not get.

### `domain/scope-overlap.ts` (new, pure)

```ts
export const MAX_BRACE_ALTERNATIVES = 16;
export function globsMayOverlap(left: string, right: string): boolean;
export type ScopeSpecificity = 0 | 1 | 2 | 3;
export function scopeSpecificity(scope: readonly string[], taskScope: readonly string[]): { tier: ScopeSpecificity; prefix: number };
```

**`globsMayOverlap`:**
1. If the globs are equal, or `matchesAny(left, [right]) || matchesAny(right, [left])`, return true. This keeps today's answers.
2. Expand `{…}` alternatives with nesting, splitting on commas at depth 0 and honouring escapes. If either side yields more than `MAX_BRACE_ALTERNATIVES`, return true.
3. For each pair of alternatives, split on `/` and run `segmentsMeet(a, i, b, j)`, memoised on `(i, j)`:
   - both ends reached: true;
   - `a[i] === "**"`: `segmentsMeet(a, i + 1, b, j)`, or (`j < b.length` and `segmentsMeet(a, i, b, j + 1)`); the same for `b[j] === "**"`;
   - one side ended: true only if the rest of the other side is all `**`;
   - otherwise `segmentMeets(a[i], b[j]) && segmentsMeet(a, i + 1, b, j + 1)`.
4. **`segmentMeets(x, y)`.** A segment is:
   - **opaque** when it holds an unescaped `(`, `)` or `|`: an extglob, whose language the check does not model. An opaque segment meets every segment;
   - **literal** when it holds no unescaped `*`, `?`, `[`, `(`, `)` or `|`; its literal value has the escapes removed;
   - a **pattern** otherwise.

   Then:
   - Two literals must be equal.
   - A literal and a pattern: the pattern segment, compiled with `Bun.Glob`, must match the literal.
   - Two patterns:
     - their literal prefixes must be prefixes of one another;
     - their literal suffixes must be suffixes of one another.

     A literal prefix runs from the start to the first unescaped `*`, `?`, `[`, `(`, `)`, `|`, `!`, `@` or `+`, and a literal suffix from after the last one to the end, so an extglob introducer never counts as literal text.

`entry-filter.ts` `scopesOverlap` keeps its signature and its empty-scope and existing-file rules, and replaces the inline glob test with `globsMayOverlap`. So the pack, `--path` and the sleep pass's decision pairs agree.

Expected answers (each also in the mirror direction):

| Task scope | Rule scope | Overlap |
|---|---|---|
| `src/feature/**` | `src/**/*.ts` | yes |
| `src/feature/**` | `src/feature/*.ts` | yes |
| `src/feature/**` | `src/*/index.ts` | yes |
| `src/feature/**` | `docs/**` | no |
| `src/feature/**` | `src/other/**` | no |
| `*.md` | `docs/*.md` | no (depths differ, no `**`) |
| `src/a.ts` | `src/{a,b}.ts` | yes |
| `src/@(app\|lib)/*.ts` | `src/app/**/*.ts` | yes |
| `src/!(legacy)/index.ts` | `src/feature/*.ts` | yes |
| `src/*(a\|b).ts` | `src/*b.ts` | yes |
| `src/\*.ts` | `src/a.ts` | no (escaped) |

**`scopeSpecificity`** works per brace alternative, so `packages/{a,b}/**` is read as `packages/a/**` and `packages/b/**`, never split inside the braces. It takes the best (lowest) tier among the entry's alternatives that overlap the task scope by `globsMayOverlap`; when none does (the entry overlaps only through an existing file), it takes the best tier among all of the entry's alternatives. Its tiers:
- 0: a literal path (no unescaped wildcard and no extglob);
- 1: a glob whose first segment is literal and that has no `**`, or that has at least two literal leading segments;
- 2: any other glob, including root-wide globs such as `*`, `*/*` and `**`;
- 3: no scope.

`prefix` is the number of literal leading segments of that best alternative.

### `domain/content-terms.ts` (new, pure)

```ts
export const CONTENT_TERM_MIN_LENGTH = 3;
export function contentTerms(text: string): string[];
```

`contentTerms` is `tokenize(text)` (from `bm25.ts`) without tokens shorter than 3 characters and without `STOP_WORDS`, a fixed list of English function words: `the and for are but not you all any can had has have her his its our out was were who why how what when where which while with without from into onto than then them they this that these those there their will would should could does did done been being also just only very more most such some each other over under about above after before again here your yours ours use used uses using via per`. The result is sorted and without duplicates.

The task's query is `contentTerms` of its title, body and criteria, joined with spaces. Because `rankBm25` tokenises its query, documents are then scored only on content terms: a score is 0 exactly when the entry shares no content term with the task.

### Context pack (`services/context.ts`)

**Rules.** `ruleCandidates` scores the rules with `rankBm25(query, rules)` and sorts by `tier`, then `PROTECTED_ORDER`, then `-prefix`, then `-score`, then id. Nothing else about the section changes.

**Knowledge.** `knowledgeCandidates` scores the non-rule entries with the same query and splits them:
- an entry whose scope is empty, or overlaps the task scope (`scopesOverlap` with the repository files), is **near**;
- any other entry is **far**. A far entry with a score of 0 is dropped.

Near entries come first, by score and then id; far entries follow, by score and then id. An in-scope entry gets no priority over an unscoped one beyond its score: a scope as broad as `**` is in scope for every task, so being in scope says little, and BM25 already rewards an entry that names the task's words.

**Footer.**
- `ContextOmission` becomes `{ section, count, ids?: string[] }`; `ids` is present on the rules entry only and lists every left-out rule id in rank order.
- `footer(budget, omitted)` renders the rules part as:

  `N constraint or decision entries (`a`, `b`, … and K more; read one with 'ari memory <id>')`

  It shows at most `OMITTED_RULE_IDS_SHOWN = 10` ids. With 10 or fewer, there is no "and K more".
- The other sections keep their counts.
- The reserve in `assemble` is computed from a worst-case footer: every candidate omitted, and the rules part listing the 10 longest rule ids and the total count. So the real footer never exceeds the reserve.

**Budget bound.** The task header and the contract fields are never omitted, so no pack is smaller than the minimal pack, the pack at `--budget 1`; call its `estimatedTokens` m. For every budget of at least m the pack fits: when the fixed part and the reserve exceed the limit, nothing else is added and the pack is the minimal pack, whose footer is no longer than the reserve; otherwise everything added fits within the limit minus the reserve. Below m the pack is the minimal pack. The test sweeps budgets on both sides of m.

### Tests

**`tests/domain/scope-overlap.test.ts`** (new):
- the table above and its mirror image (the check is symmetric);
- braces past the cap;
- escaped wildcards;
- character classes;
- the `scopeSpecificity` tiers, per brace alternative (`packages/{a,b}/**` is tier 1), the root-wide globs in tier 2, and the fallback when overlap comes only from a file.

**`tests/memory/context-rules.test.ts`** (new). It asserts relations, never absolute counts or byte sizes, so that the next task (a preamble line and fences that change how much fits) keeps it passing unchanged:
- the review's `scope.test.ts` reproduction through the pack: the rules section holds the `src/**/*.ts` constraint for a task scoped `src/feature/**` with no files there;
- `ari memory --kind constraint --path 'src/feature/**'` lists that constraint while the directory does not exist;
- the sleep pass reports a decision pair scoped `src/feature/**` and `src/**/*.ts` with no files;
- the review's `context.test.ts` reproduction at a budget that leaves rules out, asserting that:
  - the scoped constraint is included;
  - JSON `omitted` has `ids` on the rules entry only, and those ids are exactly the ranked rule candidates that are not in `knowledge`, in rank order;
  - every omitted rule is unscoped;
  - the footer shows the first `min(10, n)` of those ids and, when n is over 10, `and <n - 10> more`;
  - among unscoped rules of the same kind, one that shares the task's content terms is included before one that does not, whatever their ids;
- the knowledge section: the zero-score out-of-scope gotcha and a realistic out-of-scope entry that shares only "the", "a" and "has" with the task are gone, an out-of-scope entry that shares a content term is ranked after every near entry, and an unscoped entry stays;
- a sweep of budgets from 1 token to the full size: below m every pack has only the task and contract sections; from m up, each pack's `estimatedTokens` is within its budget.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: `globsMayOverlap` decides overlap segment by segment, with `**`, opaque extglob segments, literal-against-pattern matching, prefix and suffix checks that stop at extglob introducers, a brace cap and literal escapes. `scopesOverlap` uses it for the pack, `--path` and decision overlaps. `src/feature/**` overlaps `src/**/*.ts`, `src/feature/*.ts` and `src/*/index.ts` but not `docs/**` or `src/other/**`, the three extglob pairs overlap both ways, and the pack, `--path` and the sleep pass find rules for a directory without files.
- AC-2: Rules rank by scope specificity (computed per brace alternative, with a fallback for overlap through files, and root-wide globs in tier 2), then kind, then literal prefix, then relevance to the task's content terms, then id. The review's scoped constraint stays in the pack under budget pressure, and relevant unscoped rules outlast irrelevant ones.
- AC-3: Out-of-scope scoped entries that share no content term with the task leave the knowledge section, and those that share one rank after every in-scope or unscoped entry. A realistic out-of-scope entry sharing only function words is dropped. `context.test.ts` only drops the out-of-scope constraint.
- AC-4: The footer names up to 10 left-out rules and "and K more", and JSON `omitted` carries every id on the rules entry. The reserve covers the longest footer, so every budget from the minimal pack's size up is respected, and below it the pack is the minimal pack.
- AC-5: `docs/design.md`, `docs/reference.md` and `README.md` describe overlap (extglobs included), ranking and its relevance tiebreak, content terms, dropped and demoted entries and footer ids. The drift test passes.

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- `src/domain/scope-overlap.ts` (new);
- `src/domain/content-terms.ts` (new);
- `src/domain/entry-filter.ts`;
- `src/domain/glob.ts`, only if a shared escape helper is needed;
- `src/services/context.ts`, and `src/services/context-footer.ts` if the footer moves out;
- the two new tests and one line group of `tests/memory/context.test.ts`;
- the docs.

**Leaves alone:**
- the brief;
- BM25 itself (`domain/bm25.ts`) and `ari memory --search` ranking;
- the section order;
- the quoting of stored text and the failure section, which the next task changes.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **Over-approximation may show a rule that cannot apply.** For example, `src/*x*/a.ts` against `src/*y*/a.ts` both pass the prefix and suffix checks, and any extglob segment meets every segment. That costs some budget, never a missed rule.
- **`--path` and decision overlaps change too.** An entry or decision pair that the old check missed for lack of files now matches. The decision-pair candidates may grow in a repository with many scoped decisions; each pair is a true possible conflict.
- **Unscoped constraints are left out before scoped ones.** This happens only when the budget cannot hold all rules. The relevance tiebreak keeps the unscoped rules that share the task's words, and the footer names the rest. Rescoping a rule to `**` would not help and is not advised: it ranks the same tier as other broad globs, and the session brief shows only unscoped rules, so the rule would leave the brief.
- **The stop list is English.** Entries in other languages keep every token as a content term, which errs toward keeping entries, the same as today.
- **Conflict risk.** The next task (quote-stored-text-and-split-failures-in-the) changes the same file's candidate rendering and depends on this one.
