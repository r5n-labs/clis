---
kind: "gotcha"
scope: []
sources: ["confirm-decisions-at-a-terminal-by-retyping-the"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-17"
---
An ari note or commit message passed on the command line must not contain the words of a people-only command (the approve command name after ari): the before-shell hook denies the whole command. Pass such text in a file (git commit -F <file>) or rephrase.
