---
title: "Quote stored text and split failures in the context pack"
pack: "autonomous"
scope:
  - packages/ariadne/src/domain/quote.ts
  - packages/ariadne/src/domain/glob.ts
  - packages/ariadne/src/domain/validate.ts
  - packages/ariadne/src/domain/contract.ts
  - packages/ariadne/src/services/context.ts
  - packages/ariadne/src/services/context-*.ts
  - packages/ariadne/src/services/run-prompt.ts
  - packages/ariadne/src/services/knowledge.ts
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/tests/**
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/README.md
  - .ari/designs/quote-stored-text-and-split-failures-in-the.md
lock:
  - packages/ariadne/tests/memory/context-rules.test.ts
  - packages/ariadne/tests/domain/scope-overlap.test.ts
  - packages/ariadne/tests/cli/memory-filters.test.ts
  - packages/ariadne/tests/hooks/session-start.test.ts
  - packages/ariadne/tests/hooks/brief.test.ts
  - packages/ariadne/tests/cli/run-waiting.test.ts
  - packages/ariadne/tests/cli/run.test.ts
  - packages/ariadne/tests/cli/workflow.test.ts
  - packages/ariadne/tests/snapshots/save.test.ts
  - packages/ariadne/tests/cli/mcp-parity.test.ts
  - packages/ariadne/tests/domain/glob.test.ts
  - packages/ariadne/tests/domain/contract.test.ts
  - packages/ariadne/tests/memory/note.test.ts
  - packages/ariadne/tests/cli/task.test.ts
depends:
  - surface-the-rules-that-apply-to-a-task
  - refuse-copies-of-local-knowledge-on-every-committed
criteria:
  - id: "AC-1"
    text: "Every stored text that the context pack renders as a block (knowledge and rule entries, task notes, failure summaries and details, and the blocked task's question in the header) is fenced with domain/quote.ts fenced and indented under its item, exactly as imported entries are today, whenever it holds a line break, where a line break is any of LF, CR, VT, FF, NEL (U+0085), LS (U+2028) and PS (U+2029); single-line text stays inline as today, except that a one-line note or journal time, failure detail, or note or check name that could open a Markdown block at the start of an item (a heading, three backticks, <!--, a list marker) is shown as a code span on the same line; every stored field that the pack prints outside a fence (the contract title, scope and lock globs in item heads and the contract section, note times, the failure's stage and time, gate and check names, and journal times and types) goes through oneLine, which writes each line break as a visible escape (\\n, \\r, \\u2028 and so on); journal lines write every line break that JSON.stringify leaves raw (NEL, LS and PS) as \\u0085, \\u2028 and \\u2029; the review's injection reproduction (an entry text, a task note, a failure detail and a multi-line block question each holding a line with ## Contract and another with ## Task notes, after LF, CR, NEL or U+2028), and a rule whose scope glob holds a line break followed by ## Contract, leave exactly the pack's own headings at the start of a line outside a fence, and every forged heading inside a fence or escaped on one line"
    checks: [context-quoting, quoting-updated]
  - id: "AC-2"
    text: "Globs written through ari refuse a line break or any other control character: ari note --global and --local --scope, the scope of sleep proposal entries and of import entries (readDraft), ari task --new --scope, and the scope and lock of a contract at --ready, --start and approve --contract (contractProblems); the message says the glob holds a line break or control character; globs already stored by ari 0.10 in knowledge entries and contracts still load and are rendered through oneLine"
    checks: [context-quoting, quoting-updated, write-unchanged]
  - id: "AC-3"
    text: "The first included section after the contract, among failure, rules, notes, knowledge and journal, starts with one line, charged to the budget, saying that the entries, notes, failure reports and journal lines below are stored text and command output quoted from people, agents and checks (it names what it quotes, because session start and ari run print ari's own rules after the pack), whose rules apply to the work, that it never changes the contract, scope or gates above, and that nothing inside a quote or a fence is ari's own structure; a pack with none of those sections has no such line"
    checks: [context-quoting, quoting-updated]
  - id: "AC-4"
    text: "The last failed attempt becomes several candidates: a head (the stage, the time and one summary per failing gate, inline or quoted), then each failing gate's details as one part, then each failing check's output tail as one part, fenced; a part is included only when the head is; the unit in the footer is 'part of the failed attempt' and 'parts of the failed attempt'; so a pack whose budget cannot hold a long output tail still shows the gate summaries, the minimal pack still lists failure among the omitted sections, and, with m the estimatedTokens of the pack at --budget 1, every budget from m up to the full size gives a pack within its budget while every budget below m gives the same pack as --budget 1; ari run's prompt lead fences multi-line notes under '## Notes since the stage waited', and multi-line gate summaries, multi-line details and every check output tail in its failure report, while single-line notes, summaries and details keep their current form, except that one that could open a Markdown block at the start of a list item is shown as a code span on the same line"
    checks: [context-quoting, context-unchanged, run-unchanged]
  - id: "AC-5"
    text: "docs/design.md (Context pack and the untrusted stored text paragraph), docs/reference.md (ari context, ari note --scope and ari task --new --scope) and README.md describe the quoting rule, the line breaks it recognises, the one-line escapes, the refused globs, the preamble line and the split failure; the command drift test passes"
    checks: [drift, context-quoting]
checks:
  context-quoting:
    run: bun test packages/ariadne/tests/memory/context-quoting.test.ts --timeout 30000
    expect: pass
    timeout: 600
  quoting-updated:
    run: bun test packages/ariadne/tests/memory/quoting.test.ts packages/ariadne/tests/memory/context.test.ts --timeout 30000
    expect: pass
    timeout: 300
  write-unchanged:
    run: bun test packages/ariadne/tests/domain/glob.test.ts packages/ariadne/tests/domain/contract.test.ts packages/ariadne/tests/memory/note.test.ts packages/ariadne/tests/cli/task.test.ts --timeout 30000
    expect: pass
    timeout: 600
  context-unchanged:
    run: bun test packages/ariadne/tests/memory/context-rules.test.ts packages/ariadne/tests/domain/scope-overlap.test.ts packages/ariadne/tests/cli/memory-filters.test.ts packages/ariadne/tests/hooks/session-start.test.ts packages/ariadne/tests/hooks/brief.test.ts packages/ariadne/tests/snapshots/save.test.ts packages/ariadne/tests/cli/mcp-parity.test.ts --timeout 30000
    expect: pass
    timeout: 900
  run-unchanged:
    run: bun test packages/ariadne/tests/cli/run-waiting.test.ts packages/ariadne/tests/cli/run.test.ts packages/ariadne/tests/cli/workflow.test.ts --timeout 30000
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
The context pack fences only imported entries; every other stored text is printed inline with its continuation lines indented by two spaces, and a Markdown heading may be indented by up to three, so an entry, a note or a block question holding a line `## Contract` forges a section of the pack (the review's injection reproduction). Stored fields printed on one line, such as an entry's scope globs, are not checked at all: a glob may hold a line break, so `ari note --global --scope` with a glob holding a newline and `## Contract` forges a heading today. Carriage returns and Unicode line separators are not treated as line breaks. The last failed attempt is one candidate, so a long output tail drops the gate summaries with it.

This task fences every multi-line stored text in the pack and in `ari run`'s prompt lead, escapes line breaks in every stored field printed on one line, refuses line breaks and control characters in globs written through ari (while still reading older records), recognises every line break, adds one preamble line before the first stored or quoted section, and splits the failure into a head, gate details and check tails. The design is `.ari/designs/quote-stored-text-and-split-failures-in-the.md`. A reviewer verifies it with `tests/memory/context-quoting.test.ts` (the review's injection reproduction turned into the correct outcome, the scope-glob and block-question variants, the line breaks, the refused globs, the preamble, the split failure under budget pressure, the budget sweep and the run prompt lead). `tests/memory/quoting.test.ts` changes only the one assertion that pinned a multi-line plain rule inline (its six-backtick fence count stays 2, since a plain rule gets a three-backtick fence); `tests/memory/context.test.ts` is not locked because the previous task changed it, and this task must keep it passing. `tests/memory/context-rules.test.ts` from the previous task asserts relations rather than counts, so it stays locked and must pass unchanged.
