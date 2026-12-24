---
kind: "pattern"
scope: []
sources: ["confirm-decisions-at-a-terminal-by-retyping-the"]
status: "archived"
supersedes: []
supersededBy: "tests-reach-the-y-n-confirmation"
created: "2026-12-17"
---
Tests reach the typed confirmation of the approve command through tests/helpers/terminal-entry.ts: ari() in tests/helpers/cli.ts routes every approve argv except --config without --revoke (or with --yes) through it and types the first positional (or revoke) on stdin unless the caller passes stdin. Use ariWithoutTerminal for piped refusals, approvalAtPrompt (tests/helpers/approve-prompt.ts) to act while the prompt waits, and inPty with plain: true for a real terminal.
