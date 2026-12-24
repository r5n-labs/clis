---
kind: "pattern"
scope: []
sources: ["confirm-person-decisions-with-y-n-instead-of"]
status: "active"
supersedes: ["tests-reach-the-typed-confirmation-of"]
supersededBy: null
created: "2026-12-24"
---
Tests reach the y/N confirmation of the approve command through tests/helpers/terminal-entry.ts: ari() in tests/helpers/cli.ts routes every approve argv except --config without --revoke (or with --yes) through it and answers y on stdin unless the caller passes stdin; any other answer cancels with exit 0, so assert what was recorded, not only the exit code. Use ariWithoutTerminal for piped refusals, approvalAtPrompt (tests/helpers/approve-prompt.ts) to act while the prompt waits, and inPty for real key presses, signals and the terminal mode.
