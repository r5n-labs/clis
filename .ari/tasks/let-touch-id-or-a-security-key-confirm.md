---
title: "Let Touch ID or a security key confirm ari approve where the task runs"
pack: "autonomous"
scope:
  - packages/ariadne/src/commands/approve.ts
  - packages/ariadne/src/commands/approve-confirm.ts
  - packages/ariadne/src/commands/approve-screen.ts
  - packages/ariadne/src/services/approvals/**
  - packages/ariadne/src/services/worktrees.ts
  - packages/ariadne/src/services/presence/**
  - packages/ariadne/tests/cli/approve*.test.ts
  - packages/ariadne/tests/services/approve*.test.ts
  - packages/ariadne/tests/services/presence*.test.ts
  - packages/ariadne/tests/cli/presence*.test.ts
  - packages/ariadne/tests/cli/run-people.test.ts
  - packages/ariadne/tests/cli/run-report.test.ts
  - packages/ariadne/tests/cli/run-docs.test.ts
  - packages/ariadne/tests/cli/command-drift.test.ts
  - packages/ariadne/tests/cli/help.test.ts
  - packages/ariadne/tests/cli/install.test.ts
  - packages/ariadne/tests/helpers/approve-prompt.ts
  - packages/ariadne/tests/helpers/approve-tasks.ts
  - packages/ariadne/tests/helpers/cli.ts
  - packages/ariadne/tests/helpers/presence.ts
  - packages/ariadne/tests/helpers/presence-entry.ts
  - packages/ariadne/tests/helpers/presence-probe.ts
  - packages/ariadne/tests/helpers/pty.ts
  - packages/ariadne/tests/helpers/terminal.ts
  - packages/ariadne/tests/helpers/terminal-entry.ts
  - packages/ariadne/tests/helpers/signing.ts
  - packages/ariadne/tests/helpers/sk-signer.ts
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
  - AGENTS.md
  - SECURITY.md
lock:
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/src/services/decisions/payload.ts
  - packages/ariadne/src/services/decisions/sshsig.ts
  - packages/ariadne/src/services/decisions/recording.ts
  - packages/ariadne/src/services/hooks/shell-policy.ts
depends: []
criteria:
  - id: "AC-1"
    text: "ari approve <id>, <id> --answer, <id> --contract and --config --revoke record only after the presence step of services/presence (resolvePresence, then confirmPresence or, for a signed decision with a key, the decision's own signature). screenText in commands/approve-screen.ts stays the only layout: PresenceRequest carries the rendered screen, and only its last line depends on the method (the question with [y/N] at a terminal, one line that says to confirm with Touch ID, one line that says to touch the security key once to confirm or to sign the decision). Tests show for each of the four modes: with the fake Touch ID accepting and piped streams the decision is recorded, --json keeps stdout to the unchanged result document and the screen on stderr, and the reason handed to Touch ID is one line of at most REASON_MAX_CHARS that names the decision and the task (or the repository for a revoke); with the fake cancelling, exit 1 with ApproveNotConfirmed and the record, knowledge, snapshots and trust records unchanged; with no Touch ID and piped streams, ApproveNeedsTerminal and nothing changes"
    checks: [approve, presence]
  - id: "AC-2"
    text: "The terminal method behaves as in 0.16.0, from services/presence/terminal.ts instead of commands/approve-confirm.ts: one key press, y or Y records without Enter; any other key, Enter, a paste, Ctrl-C, Ctrl-D and the end of input record nothing and end as Cancel with exit 0 and 'Not confirmed, so nothing was recorded' ('the trust record was kept' for --revoke); keys typed before the question are discarded; SIGHUP, SIGINT and SIGTERM restore the terminal mode. The tests of approve-terminal.test.ts that pinned this on 0.16.0 pass with their expectations unchanged. InsideRun comes first in every mode, usage errors (exit 2) come before any presence or terminal check, and a decision that the task's status rules out, a stage approval without git user.name in the worktree that records it (now tagged ApproverUnknown) and a missing signing setup fail before anybody is asked (the fake Touch ID is never asked); ari approve --config and --config --yes stay presence-free and work without a terminal"
    checks: [approve, presence]
  - id: "AC-3"
    text: "Changes while the confirmation waits are refused as before, whichever method waits: a stage that ari done advanced, a question answered and asked again, a rewritten design, a changed working tree, a widened contract, changed gates, a changed locked file and a moved --onto base each fail at the terminal question with ApproveTaskChanged and the messages of 0.16.0, a test fake that holds the Touch ID dialog open shows the same for a changed working tree, and nothing is recorded"
    checks: [approve]
  - id: "AC-4"
    text: "The key method: with an sk signing key in the global git config (the stand-in sk signer as gpg.ssh.program), a decision under decisions.signing off signs exactly one ari-presence challenge and records only when its user-presence flag is set (flags 0 give ApprovePresenceMissing and nothing is recorded); under decisions.signing required with that key listed, no ari-presence challenge is signed, the decision's own ari-decision signature is the confirmation, a decision signature whose user-presence flag is clear is refused with ApprovePresenceMissing and nothing is recorded, one with the flag set is recorded and verifies against .ari/allowed_signers, and a key that refuses to sign fails with ApproveNotConfirmed without a fallback to Touch ID or the terminal"
    checks: [approve, decisions]
  - id: "AC-5"
    text: "The displayed-state guard: under a signing policy the signer handed to the recording services is wrapped by services/approvals so that, before the signing program runs, the decision about to be signed is compared with what was shown (stage name, approver, tree hash and artifact hashes for a stage; the question, its time and the answer for an answer; contract hash, gates hash, locked file hashes, scoped test hashes and the moved base for a contract, where a done task keeps its recorded gates and locks); any difference fails with ApproveTaskChanged and the signing program never starts; an in-process test changes the tree, the contract or the question after the state was taken and shows that the wrapped signer refuses while the inner signer is never called, and another shows that an accepted change of a done task whose gates or locked files changed since its finish is still signed; workflow.ts, payload.ts and recording.ts are unchanged"
    checks: [guard, decisions]
  - id: "AC-6"
    text: "The holder: ari approve <id>, --answer and --contract run in any worktree of the clone record in the worktree that holds the task (its own active pointer first, then another worktree's pointer or a run lease, else the current one), show that worktree as the row Worktree of the screen only when it is not the current one, read git user.name there, and leave the current worktree unchanged; approve no longer raises TaskHeldElsewhere, which ari task --start keeps; a test approves from the main checkout a task held by a linked worktree and the linked worktree's record gains the approval, and the run test approves a run worktree's task from the launch root"
    checks: [approve, people]
  - id: "AC-7"
    text: "The test seam and the docs: no environment variable or repository setting chooses or skips a method in src; tests replace only PRESENCE_PROVIDERS, through tests/helpers/presence.ts (still the one reader of ARI_TEST_PRESENCE), which tests/helpers/presence-entry.ts and tests/helpers/terminal-entry.ts apply before they import src/cli, and the helpers of tests/helpers/cli.ts, pty.ts and terminal.ts start every recording form of ari approve through one of the two, so no test starts the real Touch ID dialog; a test pins that routing; README, docs/reference.md, docs/design.md, SECURITY.md, packages/ariadne/AGENTS.md and the root AGENTS.md describe the three methods, the Worktree row and the holder rule, and no doc still says that a person types revoke; the command-drift, run-docs, help, session-start and agents-block tests and the whole ariadne suite pass"
    checks: [docs, presence, suite]
checks:
  approve:
    run: bun test --parallel=4 packages/ariadne/tests/cli/approve.test.ts packages/ariadne/tests/cli/approve-done.test.ts packages/ariadne/tests/cli/approve-terminal.test.ts packages/ariadne/tests/cli/approve-touch-id.test.ts packages/ariadne/tests/cli/approve-key.test.ts packages/ariadne/tests/cli/approve-holder.test.ts --timeout 120000
    expect: pass
    timeout: 1200
  presence:
    run: bun test --parallel=4 packages/ariadne/tests/services/presence.test.ts packages/ariadne/tests/services/presence-key.test.ts packages/ariadne/tests/services/presence-touch-id.test.ts packages/ariadne/tests/cli/presence-terminal.test.ts --timeout 120000
    expect: pass
    timeout: 600
  guard:
    run: bun test packages/ariadne/tests/services/approve-displayed.test.ts --timeout 120000
    expect: pass
    timeout: 600
  decisions:
    run: bun test --parallel=4 packages/ariadne/tests/cli/decisions-sign.test.ts packages/ariadne/tests/cli/decisions-gate.test.ts packages/ariadne/tests/cli/decisions-replay.test.ts packages/ariadne/tests/cli/decisions-verify.test.ts packages/ariadne/tests/cli/decisions-unpushed.test.ts --timeout 120000
    expect: pass
    timeout: 1200
  people:
    run: bun test --parallel=2 packages/ariadne/tests/cli/run-people.test.ts packages/ariadne/tests/cli/run-report.test.ts --timeout 240000
    expect: pass
    timeout: 1200
  docs:
    run: bun test --parallel=4 packages/ariadne/tests/cli/command-drift.test.ts packages/ariadne/tests/cli/run-docs.test.ts packages/ariadne/tests/cli/help.test.ts packages/ariadne/tests/hooks/session-start.test.ts packages/ariadne/tests/cli/agents-block.test.ts --timeout 120000
    expect: pass
    timeout: 600
  suite:
    run: bun test --parallel --timeout 120000 packages/ariadne/tests
    expect: pass
    timeout: 2700
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
`ari approve` records a person's decision after one `y` at a terminal (0.15.0), on a laid-out screen (0.16.0, `commands/approve-screen.ts`). It needs a terminal on both streams, so a person cannot confirm through Claude Code's `!` prefix, and an agent with a pseudo-terminal can press `y`. The presence service (`services/presence/`, not used by a command yet) offers a touch of a security key and a Touch ID dialog as well. This task wires it into `ari approve`:

- `<id>`, `--answer`, `--contract` and `--config --revoke` resolve the presence method once (a security key, else Touch ID, else one key at a terminal) and confirm with it; `--config` and `--config --yes` stay presence-free.
- One screen serves every method: `screenText` stays the only layout and only its last line depends on the method. The key reader of `commands/approve-confirm.ts` moves to `services/presence/terminal.ts` and replaces the line that asked for `y` and Return there; the terminal method behaves as in 0.16.0, a refusal included (`Cancel`, exit 0). A cancelled or failed Touch ID dialog or key touch is an error (exit 1, `ApproveNotConfirmed`), never a fallback to a weaker method.
- With a key or Touch ID the command works with piped streams; without them and without a terminal it fails with `ApproveNeedsTerminal`.
- Under the key method with a signing policy each decision's own `ari-decision` signature is the confirmation and must carry the user-presence flag; under policy `off` one `ari-presence` challenge confirms.
- A guard wraps the signer so that a key never signs a decision other than the one the person was shown.
- The task forms record in the worktree that holds the task instead of refusing with `TaskHeldElsewhere`, and the screen names that worktree when it is not the current one.

Out of scope: the inbox (bare `ari approve`, `--accept`), `ari propose`, the approve lock, `ari install --presence` and the hook relaxation for agents. Persisted `PersonAction` strings, the run report text, the result lines of `recordedText` and the JSON documents stay as they are.

Verification: the checks above. No test shows a real Touch ID dialog or needs a real key: the fake Touch ID replaces `PRESENCE_PROVIDERS.touchId`, and the stand-in sk signer works with the real `ssh-keygen -Y verify`.
