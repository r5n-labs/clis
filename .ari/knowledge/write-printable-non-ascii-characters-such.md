---
kind: "gotcha"
scope: []
sources: ["show-failing-command-output-and-progress-in-ari"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-21"
---
Write printable non-ASCII characters such as the fullwidth left square bracket (U+FF3B) that ari verify writes in place of the legacy workflow-command bracket from their code point (String.fromCodePoint behind a named constant), in source and tests alike: a backslash-u escape of a printable character can arrive in the file as the literal character, and Unicode normalisation turns that one into a plain bracket.
