# Let agents start the approval dialog after a person allows it

## Problem

An agent files the text of a decision with `ari propose` and then tells the person a command to type. When the machine has a security key or Touch ID, that typing adds nothing: the person proves their presence with the touch, not with the command. But the agent hook refuses every form of `ari approve`, so the agent cannot open the dialog. The hook's refusal, the session start and the managed `AGENTS.md` block also still say only "people run it" and do not name `ari propose`.

## Context

- `services/hooks/shell-policy.ts` denies every command that starts `ari approve` in a project with ari (`APPROVE_REASON`). It reads the whole command line, but it is early feedback and no boundary: it does not look into scripts.
- `services/presence/method.ts` `resolvePresence` picks a global `sk-` key, else Touch ID, else one key press at a terminal, or only the method in `~/.ari/confirm.json`. No command writes that file. Its keys are closed, so ari 0.17.0 refuses every approval when a key is added to it.
- `services/run-marker.ts` (`ARI_RUN`) is the only way in which ari knows that an agent started it, and only for `ari run`.
- Claude Code's `!` prefix, which a person uses, and the shell of its agent look the same to a process: both set `CLAUDECODE`, and both give pipes.
- An agent's shell can be a pseudo-terminal, and there the terminal method is a key press that the agent can send, and the picker's text prompt takes text that the agent types.
- Git's global config names the signing key and the signing program. An agent can change it with one command, and a software key of the type `sk-` signs with the user-presence flag set (`tests/helpers/sk-signer.ts` does exactly that).
- `services/hooks/home-guard.ts` already refuses an agent's writes to `~/.ari`.
- Which variables agent CLIs set for the commands they start is mostly undocumented. `CLAUDECODE` and `AI_AGENT` were read from a live Claude Code session, and `OPENCODE` from the installed OpenCode; the others come from third-party lists of such variables, for example https://docs.rs/crate/detect-coding-agent/0.1.0/source/src/providers.rs, and are not checked against the CLIs.
- When decisions are signed and the method is a security key, ari signs no challenge: the decision's own signature is the touch, `services/approvals/presence-signer.ts` checks its user-presence flag, and each worktree's signer comes from that worktree's git config.
- `os.homedir()` follows `$HOME`. `/usr/bin/id -P` on macOS does not, nor does a changed `USER` or `LOGNAME` move it (both measured on this machine); `getent passwd <uid>` is its counterpart on Linux. `os.userInfo().homedir` did not follow `$HOME` in Bun 1.5.0, but ari also runs on older Bun releases, so ari does not rely on it.
- `ari approve --config` only shows the commands and `--config --yes` trusts them, so neither opens a dialog. `trust` in a dialog comes only from the list.
- `packages/ariadne/docs/design.md` lists as an open fact whether a Touch ID dialog appears when ari starts from an agent's shell tool.
- Knowledge consulted: tests-reach-the-y-n-confirmation, presence-tests-fake-touch-id-only, ssh-keygen-y-verify-apple-openssh.

## Options

1. **A permission file in the person's home that also pins the method (chosen).** `~/.ari/agent-approvals.json` says that agents may start the dialog, and with which method: Touch ID, or one security key with its public key. While it exists, that method is the only one, for everybody on this machine.
2. **A new key in `~/.ari/confirm.json`.** One file fewer, but ari 0.17.0 would refuse every approval on that machine. Rejected.
3. **Pin the method only when a variable says that an agent started ari.** A person keeps the key press at a terminal, for example over SSH. But an agent whose variable ari does not know, or that unsets it, would get the key press too, and then answers it itself. Rejected: no environment variable may weaken the method.
4. **Let the hook allow every form.** `--answer <text>` and `--config --yes` would let the agent write the decision or skip the question. Rejected.

## Decision

**Setup.** `ari install --presence` stands alone: with any other install option it is a usage error, because it changes the person's home and not the repository. It needs a terminal (`InstallPresenceNeedsTerminal`), refuses inside `ari run`, and refuses when a variable shows that an agent started it (`InstallPresenceForPeople`). It resolves the method as an approval does and refuses the terminal method (`InstallPresenceUnavailable`). With another `HOME` than the account's it refuses as well (see *One home*). Then it asks twice:

1. One screen shows what agents may start from now on, the method (for a key its type and fingerprint), that a key press at a terminal no longer confirms a decision on this machine, and the undo. It waits for one key press, and anything but `y` cancels with exit 0. So the person has read the fingerprint before anything is signed, and a software key that needs no touch cannot confirm the setup by itself.
2. The presence step confirms it with that method, under the same lock `~/.ari/confirm.lock` as an approval, so a setup and an approval cannot wait for one touch at the same time (`PresenceBusy`). The Touch ID dialog has its own text: `let agents on this machine start ari's approval dialog`.

Only then ari writes the file (closed keys `v`, `method`, `publicKey`, `setAt`, mode 0600). When the permission is already on, it says so and asks nothing; another method needs the undo first, so no other key can replace a pinned one.

**Undo.** `ari uninstall --presence` stands alone too and removes the file, also one that cannot be read. It takes a permission away, so it asks nothing. `ari doctor` has the check `agent approvals`: off, on with the method and the date, or a failure for a file that cannot be read. It starts no check of the method itself, so it never runs the Touch ID script.

**The method.** `resolvePresence` reads the file first. A valid file means that method and that key only, and an unavailable one is an error, never a fallback. When `confirm.json` names something else, that is an error too. An unreadable file is an error for approvals and no permission for agents. Without the file everything is as in 0.17.0, with one addition: the terminal method is refused when a variable shows that an agent started ari (`ApproveAgentTerminal`), because the agent could press the key.

**One home.** ari keeps reading `$HOME/.ari` for everything: the permission, `confirm.json` and the lock, for approvals, setup, undo, hook and doctor alike, so no two files can disagree. A changed `HOME` must not hide the permission, so one guard comes first. ari asks the system's user database for the account's home, with `/usr/bin/id -P` on macOS and `/usr/bin/getent passwd <uid>` elsewhere, both by absolute path. When `$HOME` is another directory:

- An approval fails with `ApprovePresenceUnavailable` if the account's home holds a permission file, readable or not. The message names both directories. So a changed `HOME` drops neither the pinned method nor the `requireVerified` of `confirm.json`: nothing can be decided from there.
- `ari install --presence` and `ari uninstall --presence` always fail (`InstallPresenceOtherHome`), so the setup never writes and the undo never reports success beside the file that counts.
- Without a permission in the account's home, an approval works as in 0.17.0.

When the system does not know the account (a container with a bare user id), an approval uses `$HOME` as today, and the setup refuses. The lookup is a second provider next to the Touch ID one. Tests replace it, so they never look into the real home, and one test runs the real lookup in a subprocess with a changed `HOME`, `USER` and `LOGNAME` and compares only the path.

**The pinned key and signed decisions.** Under a signing policy the decision's own signature is the touch, so the pin must hold there too. Before anybody is asked, ari resolves the key of every worktree that a signed decision belongs to, and refuses one that is not the pinned key. After each signature it compares the public key inside the signature with the pinned one before anything is recorded, because the git config can change in between.

**Bare `ari approve` started by an agent** is always the read-only list, also in a pseudo-terminal: an agent never gets the picker, whose text prompt would show its words as the person's own.

**The hook.** With a valid file, outside `ari run`, the hook allows a command line that is exactly `ari approve` or `ari approve --accept <code>[,<code>...]`, optionally with `--json`. The whole line is matched as text, so there is no assignment, no `cd`, no wrapper, no pipe and no second command around it. Everything else stays refused. `ari install --presence` and `ari uninstall --presence` are refused in every directory, also outside a project.

**The dialog names the text.** When an agent starts the command, the screen lands in the agent's output, where the person may not look. While the permission is on, the Touch ID dialog therefore quotes the texts within the existing 200 characters, by one rule that never cuts silently:

- The text starts with what is recorded: the one decision, such as `answer the question of ari task "add-login": "Signed cookies"`, or the number of decisions, such as `record 3 ari decisions: …`. Trust says how many commands there are.
- The items follow in the order of recording. The room is shared evenly between their texts (the answer, the reason, the ref of a base move, the commands one by one), and a short text leaves its room to the others. A shortened text ends with `…`.
- Every item is named and every text is quoted, with at least 16 characters of it or all of it. To make room, ari first shortens the texts and then the task ids, to 12 characters at least. When that does not fit into 200 characters, ari refuses before anybody is asked (`ApproveDialogTooSmall`) and nothing is recorded: the hint is to accept fewer codes at once, and for commands to trust, that a person reads `ari approve --config` and runs `ari approve --config --yes`. About four texts with long ids fit.
- Texts are escaped before they are measured, and a quotation mark inside a text becomes an apostrophe, so a text cannot close its quotation and add an item.

The refusal also meets a person who picks many items at their own terminal while the permission is on, because ari cannot tell them from an agent by a missing variable. With a security key there is no dialog and no such limit; the touch count is on the screen.

**What agents are told.** The hook's refusal, the session start, the user skill, the prompt of `ari run` and the `AGENTS.md` block all say the same: file the answer or the reason with `ari propose`, tell the person the one command that it prints, and stop. An agent of `ari run` has nobody in its session, so its prompt and the unattended rules of the session start say how it tells them: it puts that command into its final message. Perhaps nobody reads that message, so the list of bare `ari approve` shows the proposal with the same command. The session start and `ari propose` say that the agent may start the command itself only while the permission is on and outside a run, and that it shows the person the decision first. Only people decide stays the rule in all of them.

**Which variables show an agent.** `services/agent-marker.ts` lists them. They only ever refuse something; a missing one grants nothing.

| Variable | Set for | In a person's own terminal? |
| --- | --- | --- |
| `CLAUDECODE` | commands of Claude Code's agent and of its `!` prefix | no, unless that terminal was opened from a session |
| `CODEX_THREAD_ID`, `CODEX_CI`, `CODEX_SANDBOX` | commands of Codex | no |
| `GEMINI_CLI` | commands of Gemini CLI, its `!` mode included | no |
| `COPILOT_CLI` | commands of Copilot CLI | no |
| `CURSOR_AGENT` | commands of Cursor's agent, in the CLI and in the editor's agent terminals | no; the editor's ordinary terminals do not have it |
| `OPENCODE` | OpenCode and what it starts | no |
| `AI_AGENT` | commands of an agent that names itself, such as Claude Code | no |

Left out as ambiguous: `AGENT`, `TERM_PROGRAM` and the variables that configure an agent or name an editor, because a person's shell may have them. A `!` prefix has no terminal, so there the variable takes nothing away that worked before.

**How an agent could decide in the person's place.**

- *A pseudo-terminal:* with the permission the terminal method does not exist. Without it the hook refuses the command, and the process refuses the terminal method when it sees the agent.
- *A wrapper that hides the agent* (`env -u CLAUDECODE`, `script`, `sh -c`): it is not the exact line, so the hook refuses it. A script file gets past the hook, as today; with the permission on it still meets the pinned method.
- *Another `HOME`:* `HOME=/tmp/x ari approve` is not the exact line, but an agent whose shell keeps its state can run `export HOME=/tmp/x` first. The guard of *One home* then refuses the approval.
- *Another `PATH` in such a shell:* the agent can put its own `ari` or `ssh-keygen` there. That is code of its own, like a script that edits the records, and ari never claimed to stop that; `SECURITY.md` says so, and signed decisions are the defence that CI checks.
- *A forged security key in git's config:* the file pins the public key, and another one is refused, for a challenge and for the signature of a decision, in every worktree. With Touch ID pinned, a key in the config is ignored for the confirmation. A key that was forged before the setup shows its fingerprint on the setup screen, which waits for a key press before anything is signed, and it asks for no touch; the docs tell the person to look for both.
- *A changed proposal, or two approvals at once:* unchanged from the previous task: the shown text is recorded, and one lock serialises the touches.
- *Setting up or removing the permission itself:* the hook refuses both, `~/.ari` is guarded, and the setup needs a person's own terminal and touch.
- *A touch that the person gives without reading:* the dialog quotes the text. A security key has no dialog, so there the person must read the agent's output; `SECURITY.md` says so.

## Acceptance criteria

- AC-1: setup, its refusals and its confirmation.
- AC-2: undo and `ari doctor`.
- AC-3: the pinned method for everybody, with no fallback and no other key.
- AC-4: the hook's exact forms, and everything else refused.
- AC-5: the process refuses the terminal method and the picker for an agent.
- AC-6: the dialog quotes the text while the permission is on.
- AC-7: the texts that agents read.
- AC-8: without the setup nothing else changes; test entries, docs and the whole suite.

## Scope

- New: `services/presence/agents.ts` (the file), `home-file.ts` (one reader for it and `confirm.json`), `account-home.ts` (the lookup and its guard) and `pinned-key.ts` (the key inside a signature), `services/agent-marker.ts`, `services/hooks/approve-policy.ts`, `commands/install-presence.ts`, `commands/approve-reason.ts` (the text of the dialog), `services/doctor/agent-approvals.ts`, and tests.
- Changed: `services/presence/method.ts`, `providers.ts`, `turn.ts`, `types.ts` and `preference.ts`, `services/hooks/shell-policy.ts`, `services/hooks/session-start.ts`, `services/agents-md.ts`, `services/run-prompt.ts`, `services/install/user-skill.ts`, `services/uninstall/kept.ts`, `services/doctor/run.ts`, `commands/install.ts`, `install-args.ts`, `uninstall.ts`, `propose.ts`, `approve-inbox.ts`, `approve-confirm.ts`, `approve-sections.ts`, the test entries, `test-setup.ts`, the docs, and the block in the root `AGENTS.md`.
- Locked: `services/workflow.ts`, `services/decisions/**`, `services/trust/**`, `services/presence/challenge.ts`, `services/presence/touch-id.ts`.

## Risks and open questions

- **No key press after the setup.** A person whose Touch ID is out of reach, over SSH or with a closed lid, cannot approve until they run `ari uninstall --presence`. The setup screen and the error say so.
- **A person's terminal that inherited an agent's variable**, such as one opened from an agent's session, is refused the terminal method and the picker. The message names the variable.
- **No dialog from an agent's shell.** Nobody has checked yet that macOS shows the Touch ID dialog when ari starts from an agent's shell tool. When the session cannot show one, the script ends with an error and never waits: the agent's command fails with `ApprovePresenceUnavailable`, nothing is recorded, and the agent tells the person the same command, which they type at a terminal or after `!`. The feature then saves nothing, but it decides nothing either.
- **Variables of other agents may be wrong or change.** Then the process does not see the agent, and the state is the one of today: the hook, and with the permission the pinned method.
- **An agent that edits files or runs a changed ari** gets past every method, as documented today.
- Open questions: none that need a person.
