---
kind: "pattern"
scope: ["packages/ariadne/src/services/context*.ts", "packages/ariadne/src/services/run-prompt.ts", "packages/ariadne/src/domain/quote.ts"]
sources: ["quote-stored-text-and-split-failures-in-the"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-17"
---
Quoting stored text in the context pack and the ari run prompt goes through domain/quote.ts. The body of an item goes through quoted or fencedBlock (inline when one line, fenced under the item otherwise). Stored text that starts a list item (a time, a detail, a note, a check name) goes through itemText or itemStart, which make a code span of anything that could open a block there. Fields meant for one line (globs, times, stage, gate and check names) go through oneLine. Each check output tail gets its own list item: a bare line after a one-line detail is a lazy continuation of that detail. The first included section after the contract carries STORED_TEXT_PREAMBLE, charged to its first item, and failure parts need their head candidate. Test the structure by parsing the rendered text with Bun.markdown.html, as headings() in tests/memory/context-quoting.test.ts does, never with a hand-written line tracker.
