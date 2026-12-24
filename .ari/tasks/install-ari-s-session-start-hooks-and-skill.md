---
title: "Install ari's session-start hooks and skill at user scope"
pack: "autonomous"
scope:
  - packages/ariadne/src/commands/install*.ts
  - packages/ariadne/src/services/install/user-*.ts
  - packages/ariadne/src/services/install/state.ts
  - packages/ariadne/tests/cli/install-user*.test.ts
  - packages/ariadne/tests/cli/install-paths.test.ts
  - packages/ariadne/tests/helpers/user-scope.ts
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/AGENTS.md
lock:
  - packages/ariadne/src/services/hooks/install.ts
  - packages/ariadne/src/services/install/apply.ts
  - packages/ariadne/src/services/install/planner.ts
depends: []
criteria:
  - id: "AC-1"
    text: "'ari install --scope user --yes' in a terminal, run outside any git repository with fake claude and codex binaries on PATH, writes ari's session-start entries into the fixture home's .claude/settings.json and .codex/hooks.json, the skill .claude/skills/ari/SKILL.md for Claude Code and .agents/skills/ari/SKILL.md for Codex, receipts under ~/.ari/receipts, and then ~/.ari/user-install.json, which reads back through a banditypes schema with its schema number, the ari version, the agents and the skills; no other file under the home changes, autoMemoryEnabled is never written, and the next steps tell the person to review the Codex hook in /hooks"
    checks: [user]
  - id: "AC-2"
    text: "Applying without a terminal fails with _tag UserScopeNeedsTerminal, and inside an unattended run (ARI_RUN set) with _tag InsideRun, both before any file under the home changes; --dry-run and --check work without a terminal and inside a run"
    checks: [user]
  - id: "AC-3"
    text: "--dry-run writes nothing (files and receipts unchanged) and its JSON gives, for every file that would change, the exact text that the following apply writes byte for byte; a settings file that is a symbolic link is written through, keeps its link, and its row names the link's target; a second apply reports every row unchanged and changes no byte; comments and indentation of an existing settings file survive"
    checks: [user]
  - id: "AC-4"
    text: "Without --agent, the agents are those on PATH plus those whose user file already holds ari's user entries; Cursor is dropped with a hooks-twice warning when Claude Code is chosen, unless --agent names both, which keeps Cursor and still warns (a dropped Cursor gets no row, and entries already in its file stay as they are); --hooks writes no skill; when the two skill places resolve to one file through a symbolic link, only the Claude Code row writes it and the other is skipped with a reason that names it; a SKILL.md at the skill's place that ari did not write is skipped with a reason and left byte for byte"
    checks: [user]
  - id: "AC-5"
    text: "With --scope user, each of --git-hooks, --pack, --run-setup, --signing, --task-agent, --task-model, --review-agent and --review-model exits 2 with _tag InstallScopeConflict and writes nothing; an unknown --scope exits 2"
    checks: [user]
  - id: "AC-6"
    text: "--check exits 1 when a file would change, with a failing check whose hint is 'ari install --scope user --agent <list> --yes' for the chosen agents, and exits 0 once the user install is current"
    checks: [user]
  - id: "AC-7"
    text: "The skill starts with front matter that names it ari and describes when to use it, teaches 'ari next', 'ari check', 'ari done', 'ari note', 'ari context' and blocking a task for a person, tells the agent never to run the people-only commands, carries none of ari 0.7's skill marker or skill names (the 0.7 leftover detection does not report it), and names only live commands with declared options (the command-drift test reads it)"
    checks: [user, drift]
  - id: "AC-8"
    text: "The project install is unchanged apart from a scope field of 'project' added to its JSON report; the existing install, interactive install, uninstall and help tests pass, and install-paths.test.ts is updated only to expect the new key and to stop treating --scope user as an unknown option"
    checks: [project]
checks:
  user:
    run: bun test packages/ariadne/tests/cli/install-user.test.ts --timeout 60000
    expect: pass
    timeout: 900
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 60000
    expect: pass
    timeout: 600
  project:
    run: bun test packages/ariadne/tests/cli/install.test.ts packages/ariadne/tests/cli/install-interactive.test.ts packages/ariadne/tests/cli/install-surface.test.ts packages/ariadne/tests/cli/install-check.test.ts packages/ariadne/tests/cli/install-summary.test.ts packages/ariadne/tests/cli/install-paths.test.ts packages/ariadne/tests/cli/uninstall.test.ts packages/ariadne/tests/cli/help.test.ts --timeout 60000
    expect: pass
    timeout: 1800
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
`ari install --scope user` sets ari up once for a person: it registers the frozen session-start entries of `services/hooks/user-hooks.ts` in each chosen agent's home and, per owner decision O8, installs a receipted `ari` skill where the spike (`docs/agents-user-scope.md`) verified a user skill location: `~/.claude/skills/ari/SKILL.md` (under `CLAUDE_CONFIG_DIR` when set) for Claude Code, and `~/.agents/skills/ari/SKILL.md`, which Codex, Gemini CLI and Copilot CLI read. Per O9 the user hooks are session start only. The design's `--guidance` block is replaced by the skill.

It changes personal files, so applying needs a terminal and refuses inside an unattended run; `--dry-run` and `--check` stay unattended. It never needs a git repository. Uninstalling at user scope is the next task.

A reviewer verifies it with the checks, and by running `ari install --scope user --dry-run` with `HOME` pointed at an empty directory.
