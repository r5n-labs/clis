---
kind: "pattern"
scope: ["packages/ariadne/src/services/context*.ts", "packages/ariadne/src/services/run-prompt.ts"]
sources: ["quote-stored-text-and-split-failures-in-the"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-16"
---
Context pack quoting: every stored text rendered as an item goes through domain/quote.ts quoted (inline when one line, else fencedBlock under the item) and every stored field printed on one line through oneLine; the first included section after the contract carries STORED_TEXT_PREAMBLE, charged to its first item; failure parts require their head candidate. tests/memory/context-quoting.test.ts splits the pack at every line break, tracks fences and asserts that only the pack's own headings appear outside them, so a new renderer of stored text must use these helpers.
