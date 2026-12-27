---
kind: "gotcha"
scope: ["packages/ariadne/**"]
sources: ["quote-stored-text-and-split-failures-in-the"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-16"
---
Agent edit and shell tools can turn a typed backslash-u escape for U+2028 or U+2029 into the raw character, which ends a line in JavaScript source and breaks a regular expression or string literal. In TypeScript write the code point escape with braces (and the u flag on a regular expression); in Markdown name the character as U+2028. Check a file for raw separators with a bun one-liner before committing.
