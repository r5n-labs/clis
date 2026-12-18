---
kind: "pattern"
scope: []
sources: ["harden-model-names-the-review-copy-and-the"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-16"
---
The inTerminal helper in tests/helpers/terminal.ts mocks the clack prompts and ignores their validate option, so a test that a prompt rejects an answer and asks again needs the pseudo-terminal helper tests/helpers/pty.ts: inPty takes an env (for a PATH with fake agents) and a step can wait for shown text, such as the validation message, instead of a prompt.
