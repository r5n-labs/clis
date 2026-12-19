---
kind: "gotcha"
scope: []
sources: ["quote-stored-text-and-split-failures-in-the"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-17"
---
A Markdown list item's content is parsed as blocks: stored text that starts an item (a time, a detail, a note) can open a heading, a fence or an HTML block there, and an empty item right under a line of text underlines that line as a setext heading. Render such text with quote.ts itemStart or itemText, and test the pack's structure with Bun.markdown.html, not a hand-written line tracker.
