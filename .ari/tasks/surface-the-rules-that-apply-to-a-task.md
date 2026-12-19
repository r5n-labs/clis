---
title: "Surface the rules that apply to a task's scope"
pack: "autonomous"
scope:
  - packages/ariadne/src/domain/scope-overlap.ts
  - packages/ariadne/src/domain/content-terms.ts
  - packages/ariadne/src/domain/entry-filter.ts
  - packages/ariadne/src/domain/glob.ts
  - packages/ariadne/src/services/context.ts
  - packages/ariadne/src/services/context-*.ts
  - packages/ariadne/tests/**
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/README.md
  - .ari/designs/surface-the-rules-that-apply-to-a-task.md
lock:
  - packages/ariadne/tests/cli/memory-filters.test.ts
  - packages/ariadne/tests/memory/quoting.test.ts
  - packages/ariadne/tests/memory/sleep.test.ts
  - packages/ariadne/tests/domain/glob.test.ts
  - packages/ariadne/tests/domain/bm25.test.ts
  - packages/ariadne/tests/cli/mcp-parity.test.ts
  - packages/ariadne/tests/hooks/brief.test.ts
  - packages/ariadne/tests/hooks/session-start.test.ts
  - packages/ariadne/tests/cli/run-waiting.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "domain/scope-overlap.ts exports globsMayOverlap(a, b), which is true whenever some path could match both globs: it is true when either glob matches the other as a path, and otherwise compares the globs segment by segment, lets ** stand for any number of segments on either side, treats a segment holding an unescaped (, ) or | (a Bun extglob) as a pattern that meets any segment, matches a literal segment against a pattern segment with Bun.Glob, and treats two pattern segments as compatible unless their literal prefixes or literal suffixes contradict, where a literal prefix or suffix stops at the first unescaped *, ?, [, (, ), |, !, @ or +; braces are expanded to at most 16 alternatives per glob, and a glob with more is treated as overlapping everything; escaped wildcards are literal; scopesOverlap uses it in place of the match-either-way test and keeps the empty-scope and existing-file rules, so the context pack, --path filters and the sleep pass's decision overlaps agree; a task scope of src/feature/** (a directory with no files yet) overlaps a rule scoped to src/**/*.ts, src/feature/*.ts and src/*/index.ts, and not one scoped to docs/** or src/other/**; src/@(app|lib)/*.ts overlaps src/app/**/*.ts, src/!(legacy)/index.ts overlaps src/feature/*.ts, and src/*(a|b).ts overlaps src/*b.ts, each in both directions; through the pack, the review's scope reproduction puts the src/**/*.ts constraint in the rules section, ari memory --kind constraint --path 'src/feature/**' lists it although the directory does not exist, and the sleep pass reports a decision pair that overlaps only through a directory with no files"
    checks: [scope-overlap, context-rules, filters-unchanged]
  - id: "AC-2"
    text: "The rules section orders constraints and decisions by how specific their scope is (tier 0 a literal path; tier 1 a glob whose first segment is literal and that has no ** or at least two literal leading segments; tier 2 any other glob, so * and */* rank there; tier 3 no scope), computed per brace alternative and taken from the entry's best glob among those that overlap the task scope, or from its best glob overall when it overlaps only through an existing file; then constraint before decision; then the longer literal prefix; then the higher BM25 score against the task's content terms (tokens of at least 3 characters outside a fixed stop list, from the title, body and criteria); then id; so under budget pressure unscoped rules are left out before rules scoped to the task, and among unscoped rules the least relevant to the task text are left out first, whatever their id; the review's reproduction (a constraint scoped to the task among 30 unscoped rules, at a budget that leaves rules out) includes the scoped constraint"
    checks: [context-rules, context-updated]
  - id: "AC-3"
    text: "The knowledge section leaves out an entry whose scope is not empty, does not overlap the task scope and shares no content term with the task; it ranks in-scope and unscoped entries first by BM25 score against the task's content terms, then id, and after all of them the out-of-scope scoped entries that do share a content term, by score, then id; the review's reproduction no longer includes the out-of-scope gotcha, and a realistic out-of-scope entry that shares only words such as the, a and has with the task is left out too; tests/memory/context.test.ts changes only to drop the out-of-scope constraint from the pack it lists"
    checks: [context-rules, context-updated]
  - id: "AC-4"
    text: "When rules are left out, the footer names up to 10 of them in rank order as code spans, then 'and K more' for the rest, and says to read one with ari memory <id>; JSON omitted gains ids (every left-out rule id in rank order) on the rules entry only; the bytes reserved for the footer cover the longest possible id list; with m the estimatedTokens of the pack at --budget 1, which is the smaller of the minimal pack (task and contract sections only, with its footer) and the whole pack, every budget from m up to the full size gives a pack whose estimatedTokens is at most the budget, and every budget below m gives the same pack as --budget 1, which a test checks over a sweep of budgets, including a fixture whose whole pack is smaller than the minimal pack"
    checks: [context-rules, context-updated, filters-unchanged]
  - id: "AC-5"
    text: "docs/design.md (Context pack), docs/reference.md (ari context JSON omitted and the --path filter) and README.md describe the overlap rule for globs without files and extglobs, the rule ranking and its relevance tiebreak, the content terms, the dropped and demoted out-of-scope entries and the footer's ids; the command drift test passes"
    checks: [drift, context-rules]
checks:
  scope-overlap:
    run: bun test packages/ariadne/tests/domain/scope-overlap.test.ts --timeout 30000
    expect: pass
    timeout: 300
  context-rules:
    run: bun test packages/ariadne/tests/memory/context-rules.test.ts --timeout 30000
    expect: pass
    timeout: 600
  context-updated:
    run: bun test packages/ariadne/tests/memory/context.test.ts --timeout 30000
    expect: pass
    timeout: 300
  filters-unchanged:
    run: bun test packages/ariadne/tests/cli/memory-filters.test.ts packages/ariadne/tests/memory/quoting.test.ts packages/ariadne/tests/memory/sleep.test.ts packages/ariadne/tests/domain/glob.test.ts packages/ariadne/tests/domain/bm25.test.ts packages/ariadne/tests/cli/mcp-parity.test.ts packages/ariadne/tests/hooks/brief.test.ts packages/ariadne/tests/hooks/session-start.test.ts packages/ariadne/tests/cli/run-waiting.test.ts --timeout 30000
    expect: pass
    timeout: 900
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
A rule reaches an agent only through the context pack's rules section, which keeps constraints and decisions whose scope overlaps the task's. Overlap is decided by matching one glob against the other as if it were a path, or through a file git lists, so a task that creates a new directory (`src/feature/**`, no files yet) gets no rule scoped to `src/**/*.ts`. Under budget pressure the section is sorted by kind only, so a constraint scoped to exactly the files the task touches is dropped while thirty unscoped rules stay, and unscoped rules are dropped alphabetically. The knowledge section keeps out-of-scope entries, because BM25 gives a positive score to any shared word, "the" included, and the footer says only how many entries were left out.

This task replaces glob overlap with a segment-wise check that holds without files and treats extglobs conservatively, ranks rules by how specific their scope is and then by relevance to the task's content terms, drops scoped entries that neither overlap the task nor share a content term with it, ranks the remaining out-of-scope ones last, and names the left-out rules. The design is `.ari/designs/surface-the-rules-that-apply-to-a-task.md`. A reviewer verifies it with `tests/domain/scope-overlap.test.ts` (a table of glob pairs that must and must not overlap, extglobs included) and `tests/memory/context-rules.test.ts` (the review's scope and context reproductions turned into the correct outcome through the pack, the `--path` filter and the sleep pass, the footer ids, and the budget sweep). `context-rules.test.ts` asserts relations, never absolute counts (the omitted ids are exactly the rank-order candidates that were not included, they are all unscoped, the footer shows the first min(10, n) of them and 'and n-10 more', the scoped constraint is included), so the next task, which adds a preamble line and fences, keeps it passing unchanged. `tests/memory/context.test.ts` changes only where it listed the out-of-scope constraint.
