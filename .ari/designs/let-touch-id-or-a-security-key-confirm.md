# Let Touch ID or a security key confirm ari approve where the task runs

## Problem

`ari approve <id>`, `--answer`, `--contract` and `--config --revoke` record a person's decision after one `y` at a terminal (0.15.0), on a laid-out screen (0.16.0). Three costs remain:

- Stdin and stdout must both be terminals (`ApproveNeedsTerminal`), so a person cannot confirm through Claude Code's `!` prefix, whose streams are pipes.
- The key press is a weak signal: an agent with a pseudo-terminal of its own presses `y` too.
- A task that another worktree holds (a linked worktree's pointer or a run lease) is refused with `TaskHeldElsewhere`, so the person must find that worktree and `cd` into it first.

`services/presence/` can already ask for a touch of a security key, a Touch ID dialog or a line at a terminal, but no command uses it, and its terminal line (`y` or `yes`, then Return) is the older question that 0.15.0 replaced.

## Context

- `commands/approve.ts` checks the mode (`approveMode`, usage errors), requires the terminals (`requireTerminalFor`), resolves the root, calls `requireHeldHere` and then, per mode, `confirmTaskDecision(root, decision, prepareSigner)` and the recording service (`approveStage`, `resolveTask`, `amendTask`) with the returned signer. `--config --revoke` calls `confirmRevoke`. The results are rendered with `recordedText`.
- `commands/approve-confirm.ts` `confirmTaskDecision` reads the task, runs `requireAcceptable` (a dry run of the domain transition), prepares the signer (`decisionSigner`, null without a signing policy), takes the frozen state, shows `screenText(decisionScreen(...))`, reads one key (`confirmYes`, `askForKey`, `discardTypeAhead`, `readKey`), reads again and refuses with `ApproveTaskChanged` on `basisChange` or `frozenChange`.
- `commands/approve-screen.ts` `screenText` lays out the heading, the task, the labelled rows and, as its last line, the question with `[y/N] `. Text of a task stays right of the labels, so it cannot pass for the question.
- `services/presence/`: `resolvePresence(root)` picks `key` (an `sk-` key from the global or system git config), `touch-id` or `terminal`, or only the method that `~/.ari/confirm.json` names. `confirmPresence(choice, { digest, reason, lines })` prints the lines and runs the method. `requireSignaturePresence` reads the user-presence flag after verification. `PRESENCE_PROVIDERS.touchId` is the test seam, and `tests/helpers/presence.ts` is the only reader of `ARI_TEST_PRESENCE`.
- `services/decisions/recording.ts` `signerOf` signs the payload in the namespace `ari-decision` and verifies it against the policy's signers. The services call it outside the record lock, and `sealDecision` derives the payload again under the lock.
- `workflow.ts` `amendTask` on a done task keeps the recorded gates hash and lock hashes, while `amendedState` in `approve-confirm.ts` hashes the present ones.
- `services/worktrees.ts` `claimsElsewhere(root)` maps task ids to the worktrees that hold them. `requireHeldHere` is used only by approve; `ari task --start` raises `TaskHeldElsewhere` from `workflow.ts`.
- Tests: `ari()` in `tests/helpers/cli.ts` starts the confirming forms through `tests/helpers/terminal-entry.ts` and answers `y`; `ariWithoutTerminal`, `inPty`, `runWithTerminal` and `spawnAri` start the plain entry. On a Mac with Touch ID the plain entry would show a real dialog once approve uses the presence service. Two tests outside `approve-terminal.test.ts` reach it that way today: `approve-done.test.ts` through `ariWithoutTerminal` and `verify-squash-merged-finish.test.ts` through `inPty`.
- Knowledge consulted:
  - the-decision-services-approvestage-resolvetask-amendtask: the re-read after the confirmation must stay.
  - tests-reach-the-y-n-confirmation: how the tests reach the question today.
  - presence-tests-fake-touch-id-only: fake Touch ID only through `PRESENCE_PROVIDERS.touchId`, and drive the key method with the stand-in sk signer in the global git config.
  - ssh-keygen-y-verify-apple-openssh: the user-presence flag must be read from the signature after verification.
  - run-the-whole-ariadne-suite-with: the suite runs with `--parallel`.

## Options

1. **Resolve the method in `approve-confirm.ts`, render the one screen for it, and let the presence service run the method (chosen).** The read, the acceptability rule, the frozen state and the re-read stay where they are. The key reader moves into `services/presence/terminal.ts`. With a key under a signing policy the decision's own signature is the confirmation, so there is nothing to re-read after a wait, and a guard on the signer takes that place. It costs a signer wrapper in a new `services/approvals/` module.
2. **Let the presence service lay out the screen from labelled rows.** The service would then own the approve layout, and a second caller would have to bend to it. Rejected: `screenText` is the only layout, and the service only needs text.
3. **Move the confirmation into the recording services.** It removes the gap between the re-read and the service's own read, but puts a person's prompt inside services that `ari run` shares and changes the locked `workflow.ts`. Rejected.
4. **Always sign an `ari-presence` challenge with a key, also under a signing policy.** Simple, but two touches per decision, and the challenge is not committed, so CI cannot see it. Rejected.

For the holder: **find the worktree that holds the task and run everything with it as the root (chosen)**, or keep refusing with a better hint, which leaves the detour in place. The services already take a root, so no service changes.

## Decision

Option 1.

**The screen.** `screenText(screen, ending)` takes how the screen ends: `terminal` (the question and `[y/N] `, byte for byte as today), `touch-id` (`Confirm with Touch ID.`), `key` (`Touch your security key once to confirm.`) or `signature` (`Touch your security key once to sign the decision.`). Everything above the last line is the same for every method. A decision that another worktree records gets the row `Worktree` with its path, before `Signature`.

**The presence request.** `PresenceRequest` becomes `{ digest, reason, screen, kept }`: the rendered screen, and what stays as it was when the person says no at the terminal (`nothing was recorded`, `the trust record was kept`). `confirmPresence` writes the screen and runs the method; `visibleLine` and the prompt constant of `confirm.ts` go, because the screen already escapes and wraps its text.

**The terminal method.** `askForKey`, `discardTypeAhead`, `readKey` and the answer rule move from `approve-confirm.ts` into `services/presence/terminal.ts` as `confirmAtTerminal(screen, kept)` and replace the line reader there. The behaviour is that of 0.16.0: raw mode on, 100 ms of type-ahead discarded, then the screen, one read, the mode restored on every path and on a signal, `Cancel` for everything but `y` or `Y`. The terminal can therefore no longer end in `ApproveNotConfirmed`, and the failure texts name only the key and Touch ID.

**`commands/approve-confirm.ts`.** `confirmTaskDecision({ here, root }, decision, prepareSigner)`:

1. reads the task and runs `requireAcceptable`, prepares the signer, then `resolvePresence(root)`, so refusals by status, by signing setup and by an unset `user.name` come before anybody is asked, and `ApproveNeedsTerminal` now comes from the presence service with its own text, which names the other two methods;
2. takes the frozen state and builds the screen;
3. with the method `key` and a signer, writes the screen with the ending `signature` and returns the signer wrapped twice: the displayed-state guard outside, the presence check (`requireSignaturePresence(entry.signature, "ari-decision", requireVerified)` on the signature that `signerOf` has verified) inside. A failed signing becomes `ApproveNotConfirmed`, as for the challenge; the two share one helper in `challenge.ts`;
4. otherwise runs `confirmPresence`, reads again, refuses with `ApproveTaskChanged` as today, and returns the signer wrapped by the guard (or null).

The digest of the challenge is the sha-256 of the stable line of the decision, the holder, the record's status, stage and question, and the frozen state. The reason for Touch ID is one verb phrase per kind, because macOS shows it as `"osascript" is trying to <reason>`: `approve the design stage of ari task "<id>"`, `answer the question of ari task "<id>"`, `accept the changed contract of ari task "<id>"`, `forget ari's trust record of <root>`. `presenceReason` keeps escaping it and cutting it at `REASON_MAX_CHARS`.

`confirmRevoke(root)` resolves the method with the worktree's root and confirms its own screen the same way; a key signs one challenge, because a revoke records no signed decision.

**`services/approvals/displayed.ts`.** `displayedSigner(signer, shown)` holds the decision, the record read before the confirmation, the stage name and the frozen state. Before it calls the inner `sign` it compares the applied record with them: stage name, approver, tree hash and artifact hashes for a stage; the question, the time of the last `blocked` event and the answer for an answer; contract hash, gates hash, lock hashes, scoped test hashes of a started task and the moved base for a contract. A done task keeps its recorded gates and lock hashes, so for it these two are compared with the record that was read, not with the present files. A difference throws `ApproveTaskChanged` (`Task "<id>" changed after it was shown (<what>), so nothing was signed or recorded`), and the inner signer never runs. The type of a pending decision, the frozen parts and their change texts move there from `approve-confirm.ts`. `services/approvals/presence-signer.ts` holds the presence check of the key method.

**`commands/approve.ts`.** `requireOutsideRun` stays first and `approveMode` second; `requireTerminalFor` goes. The task modes take `holder = await holderOf(root, id)` and pass it to every service, `gitUserName`, `decisionSigner` and `snapshotAutomatically`. A missing `user.name` is an `Exit` tagged `ApproverUnknown` that names the worktree. JSON results and the lines of `recordedText` stay.

**`services/worktrees.ts`.** `requireHeldHere` becomes `holderOf(root, id)`: the current root when its own pointer names the task, else `claimsElsewhere(root).get(id)`, else the current root. `TASK_HELD_ELSEWHERE` stays for `workflow.ts`.

**Tests.** `cliEnv` sets `ARI_TEST_PRESENCE=unavailable` through the constant of `tests/helpers/presence.ts`, so every fixture has no Touch ID unless a test asks for it. `terminal-entry.ts` (faked terminals) and the new `presence-entry.ts` (streams as they are) apply the test presence before they import `src/cli`; without the variable they throw before ari starts. `entryOf(args)` in `tests/helpers/cli.ts` names the presence entry for every recording form, and `ariWithoutTerminal`, `spawnAri`, `inPty` and `runWithTerminal` use it, so no helper can start the plain entry for one. `ari()` keeps answering `y` at faked terminals, which leaves every existing test on the released behaviour. The fake gains `hold`: it writes a marker, reads one line and confirms only on `accept`. `tests/helpers/approve-tasks.ts` takes over the fixtures that the terminal and the Touch ID tests share.

- `approve-terminal.test.ts` keeps its expectations for the key press; the group without a terminal expects the presence service's text.
- `approve-touch-id.test.ts` (new): the four modes with accept and cancel over pipes, the reasons, what fails before anybody is asked, the last line of the screen, a held dialog while the tree changes.
- `approve-key.test.ts` (new): the challenge under policy `off`, the decision's own signature under `required`, a clear flag, a key that refuses.
- `approve-holder.test.ts` (new): a linked worktree's task approved, answered and accepted from the main checkout; `run-people.test.ts` approves from the launch root.
- `approve-displayed.test.ts` (new, in-process): the guard with a capturing signer, and the done task whose gates and locked file changed since its finish.
- `presence-terminal.test.ts` is rewritten for one key press at the probe.

**Docs.** README, `docs/reference.md`, `docs/design.md`, `SECURITY.md`, `packages/ariadne/AGENTS.md` and the root `AGENTS.md` describe the three methods, what each failure means, the `Worktree` row and the holder rule, and the two sentences that still have a person type `revoke` go.

## Acceptance criteria

- AC-1: the four recording forms confirm through the presence step on one screen whose last line alone depends on the method; accept, cancel and unavailable are shown for each form.
- AC-2: the terminal method behaves as in 0.16.0 from `services/presence/terminal.ts`, and `InsideRun`, usage errors, status rules, `ApproverUnknown` and signing setup errors come before anybody is asked; `--config` and `--config --yes` stay presence-free.
- AC-3: changes while the confirmation waits are refused with `ApproveTaskChanged` and today's messages, at the terminal question and behind a held Touch ID dialog.
- AC-4: the key method signs one `ari-presence` challenge under policy `off` and none under `required`, where the decision's own signature must carry the user-presence flag.
- AC-5: the displayed-state guard refuses before the signing program runs when the decision differs from what was shown, and still lets an accepted change of a done task through.
- AC-6: the task forms record in the worktree that holds the task, the screen names it when it is not the current one, and approve no longer raises `TaskHeldElsewhere`.
- AC-7: the two test entries are the only way tests reach the step, a test pins that, and the docs describe the behaviour.

## Scope

- Changed: `src/commands/approve.ts`, `approve-confirm.ts`, `approve-screen.ts`, `src/services/worktrees.ts`, `src/services/presence/` (`types.ts`, `confirm.ts`, `terminal.ts`, `challenge.ts`); new `src/services/approvals/displayed.ts` and `presence-signer.ts`.
- Tests: the helpers and test files that the contract lists.
- Docs: README, `docs/reference.md`, `docs/design.md`, `SECURITY.md`, `packages/ariadne/AGENTS.md`, root `AGENTS.md`.
- Untouched and locked: `workflow.ts`, `decisions/payload.ts`, `decisions/sshsig.ts`, `decisions/recording.ts`, `hooks/shell-policy.ts`. The hook keeps denying every approve form to agents.
- Left for later tasks: the inbox, `--accept`, `ari propose`, the approve lock, `ari install --presence` and the hook relaxation.

## Risks and open questions

- **A real Touch ID dialog in a test.** The development machine has Touch ID, so an escaped dialog would appear in front of its owner. The helpers route every recording form through the two entries, a test pins the routing, and before the first run of the approve tests the suite runs under a sandbox profile that denies `/usr/bin/osascript`, so an escape fails instead of asking. The `ari` shim on a fake agent's `PATH` keeps the plain entry; it runs inside `ari run`, where `InsideRun` comes first.
- **No way back to the terminal.** On a Mac with an enrolled finger the terminal question is no longer offered, and a dialog that the session cannot show (a remote shell) fails with `ApprovePresenceUnavailable` instead of falling back. That is the rule of the presence service: a fallback would let an agent choose the weakest method.
- **The gap after the re-read.** Without a signing policy the services still read the task after the re-read, as today. With one, the guard closes the gap for what the signature covers.
- **A failed key signing** for another reason than a missing touch, such as a missing key file, also surfaces as `ApproveNotConfirmed`, with the program's own words in the message, as the challenge already does.
- **Recording into a run worktree while its agent works there** is what a person did before with `cd`; the run reads the record on its next turn, as before.
- Open questions: none that need a person.
