---
title: "Let agents start the approval dialog after a person allows it"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/presence/**
  - packages/ariadne/src/services/agent-marker.ts
  - packages/ariadne/src/services/hooks/approve-policy.ts
  - packages/ariadne/src/services/hooks/shell-policy.ts
  - packages/ariadne/src/services/hooks/session-start.ts
  - packages/ariadne/src/services/agents-md.ts
  - packages/ariadne/src/services/run-prompt.ts
  - packages/ariadne/src/services/install/user-skill.ts
  - packages/ariadne/src/services/uninstall/kept.ts
  - packages/ariadne/src/services/doctor/**
  - packages/ariadne/src/commands/approve*.ts
  - packages/ariadne/src/commands/propose.ts
  - packages/ariadne/src/commands/install*.ts
  - packages/ariadne/src/commands/uninstall*.ts
  - packages/ariadne/tests/**
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
  - AGENTS.md
  - test-setup.ts
lock:
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/src/services/decisions/**
  - packages/ariadne/src/services/trust/**
  - packages/ariadne/src/services/presence/challenge.ts
  - packages/ariadne/src/services/presence/touch-id.ts
depends: ["record-the-listed-decisions-with-one-confirmation"]
criteria:
  - id: "AC-1"
    text: "ari install --presence at a terminal shows one screen (what agents may start, the method with the type and fingerprint of a key, that a key press no longer confirms a decision, the undo), confirms through the presence step itself, and only then writes ~/.ari/agent-approvals.json (closed keys v, method, publicKey, setAt, mode 0600). A cancelled confirmation writes nothing. Without a terminal (InstallPresenceNeedsTerminal), inside ari run (InsideRun), when a variable shows that an agent started it (InstallPresenceForPeople) and with only the terminal method available (InstallPresenceUnavailable) it fails before anybody is asked. Any other install option next to it is a usage error (exit 2). With the permission already on it reports the date and asks nothing; with an unreadable file it fails with AgentPermissionInvalid"
    checks: [setup]
  - id: "AC-2"
    text: "ari uninstall --presence removes the file, also an unreadable one, asks nothing, takes no other option and refuses inside ari run. ari doctor has the check 'agent approvals' in and outside a repository: ok and off without the file, ok with the method and the date with a valid one, fail with the undo as hint for an unreadable one"
    checks: [setup, doctor]
  - id: "AC-3"
    text: "While the file exists, its method is the only one for everybody on the machine: Touch ID stays Touch ID when a key appears in the global git config, a key other than the one that was set up is refused, nothing falls back to another method or to the key press, and confirm.json must name the same method while its demand for user verification stays. A file that is not valid (not JSON, an unknown key, another version, the terminal method, a key without its public key, no date) gives agents no permission and stops every approval with ApprovePresenceUnavailable, whose hint names the undo"
    checks: [method, setup]
  - id: "AC-4"
    text: "With a valid file and outside ari run the before-shell hook allows a command line that is exactly 'ari approve' or 'ari approve --accept <code>[,<code>...]', optionally with --json, and still denies every other form (an id, --answer, --contract, --config, --config --yes), every wrapped one (an assignment such as HOME= or PATH=, env, sh -c, script, a pipe, a redirection, a second command, a substitution, another path to ari), 'ari memory --restore', and 'ari install --presence' and 'ari uninstall --presence' in and outside a project. Without a valid file, or inside ari run, it denies all of them. The home guard keeps an agent from writing or removing the file"
    checks: [hook]
  - id: "AC-5"
    text: "The process enforces it too: when a variable that agent CLIs set shows that an agent started ari, the terminal method is refused with ApproveAgentTerminal, also in a pseudo-terminal and without any setup, and bare ari approve is the read-only list and never the picker. Such a variable takes nothing else away, and removing it gives no method that the permission file does not allow"
    checks: [method, setup]
  - id: "AC-6"
    text: "While the permission is on, the Touch ID dialog quotes the start of each answer, reason, base move and command to trust, on one line within REASON_MAX_CHARS, and a quotation mark or line break inside a text cannot end the quotation. Without the permission the text of the dialog is the one of the previous task"
    checks: [setup]
  - id: "AC-7"
    text: "The hook's refusal, the rules at the session start (project and user scope), the line for a blocked task, the user skill, the prompt of ari run and the managed AGENTS.md block with its copy in the root AGENTS.md tell an agent to file the answer or the reason with ari propose and to tell the person the one command that it prints, and keep the rule that only people decide. Only while the permission is on and outside ari run do the session rules and ari propose say that the agent may start the command itself, after it has shown the person the decision"
    checks: [hook, texts, setup]
  - id: "AC-8"
    text: "Without the setup every released form keeps its screens, documents, messages and tags, apart from the refusals of AC-5. The new forms start through the two test entries, which the pin test names, so no test shows a real Touch ID dialog, and the suite does not depend on the agent that runs it. README, docs/reference.md, docs/design.md, SECURITY.md, packages/ariadne/AGENTS.md and the root AGENTS.md (under 150 lines) describe the setup, its limits and the undo; the drift, help and docs tests and the whole ariadne suite pass"
    checks: [approve, docs, suite]
checks:
  setup:
    run: bun test --parallel=4 packages/ariadne/tests/cli/install-presence.test.ts --timeout 120000
    expect: pass
    timeout: 900
  method:
    run: bun test --parallel=4 packages/ariadne/tests/services/presence-agents.test.ts packages/ariadne/tests/services/presence.test.ts packages/ariadne/tests/services/presence-key.test.ts packages/ariadne/tests/services/presence-turn.test.ts --timeout 120000
    expect: pass
    timeout: 900
  hook:
    run: bun test --parallel=4 packages/ariadne/tests/hooks/approve-dialog.test.ts packages/ariadne/tests/hooks/people-only.test.ts packages/ariadne/tests/hooks/shell-mentions.test.ts --timeout 120000
    expect: pass
    timeout: 900
  doctor:
    run: bun test --parallel=4 packages/ariadne/tests/cli/doctor.test.ts packages/ariadne/tests/cli/doctor-run.test.ts packages/ariadne/tests/cli/doctor-signing.test.ts --timeout 120000
    expect: pass
    timeout: 1200
  texts:
    run: bun test --parallel=4 packages/ariadne/tests/hooks/session-start.test.ts packages/ariadne/tests/cli/agents-block.test.ts packages/ariadne/tests/cli/run-unattended.test.ts packages/ariadne/tests/cli/install-user.test.ts --timeout 120000
    expect: pass
    timeout: 1200
  approve:
    run: bun test --parallel=4 packages/ariadne/tests/cli/approve.test.ts packages/ariadne/tests/cli/approve-terminal.test.ts packages/ariadne/tests/cli/approve-touch-id.test.ts packages/ariadne/tests/cli/approve-key.test.ts packages/ariadne/tests/cli/approve-accept.test.ts packages/ariadne/tests/cli/approve-picker.test.ts packages/ariadne/tests/cli/propose.test.ts --timeout 240000
    expect: pass
    timeout: 1800
  docs:
    run: bun test --parallel=4 packages/ariadne/tests/cli/command-drift.test.ts packages/ariadne/tests/cli/run-docs.test.ts packages/ariadne/tests/cli/help.test.ts packages/ariadne/tests/cli/install-surface.test.ts --timeout 120000
    expect: pass
    timeout: 900
  suite:
    run: bun test --parallel --timeout 120000 packages/ariadne/tests
    expect: pass
    timeout: 3600
invariants:
  - bun check
  - bun biome check packages/ariadne test-setup.ts
  - bun run lint:size
budget:
  attempts: 4
---
An agent can file the text of a decision and the person can record it with one short command, but the person still has to type that command, although the touch and not the typing proves that they are there. This task lets an agent start the dialog, and only after a person allowed it on this machine:

- `ari install --presence`, confirmed through the presence step itself, records the permission in the person's home together with the one method that confirms a decision from then on. `ari uninstall --presence` takes it back, and `ari doctor` shows it.
- The agent hook then allows exactly bare `ari approve` and `ari approve --accept <codes>`, outside `ari run`. The process enforces the method by itself, because the hook does not see into scripts.
- A key press is something that an agent can send, so it confirms nothing while the permission is on, and it is refused whenever a variable shows that an agent started ari.
- The dialog quotes the text, because the screen lands in the agent's output.
- The texts that agents read teach the proposal and the one short command. Only people decide stays the rule.

Out of scope: any form with a decision's text on the command line, `--config --yes` and `ari memory --restore` stay with people, and `~/.ari/confirm.json` keeps its format.

Verification: the checks above. No test shows a real Touch ID dialog or needs a real key. The variables of agent CLIs other than Claude Code come from third-party lists and are not checked against those CLIs.
