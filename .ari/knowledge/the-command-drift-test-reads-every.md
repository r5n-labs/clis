---
kind: "gotcha"
scope: []
sources: ["report-and-set-up-decision-signing-in-doctor"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-18"
---
The command drift test reads every quoted or backticked span in the docs and in source strings that starts with the word ari followed by a lower-case word as a command, so user-facing text that begins like a sentence about ari (for example 'ari lists your key') fails it; start such text with another word.
