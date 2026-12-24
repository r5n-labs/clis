# Install ari's session-start hooks and skill at user scope

## Problem

A person who uses ari in many repositories has to run `ari install` in each one before an agent gets the session brief there. The earlier tasks on this branch built the pieces of a user scope, but nothing writes them yet:

- `services/hooks/user-hooks.ts` renders frozen session-start entries for each agent's home (`userHooksFile`) with receipts in `~/.ari/receipts/user-hooks.json`;
- `services/hooks/user-scope.ts` makes such a copy step aside where the repository registers ari itself.

`ari install` has no `--scope` option. It always resolves a git repository (`projectRoot()`), so it cannot run from a home directory or outside git.

The owner decided:

- **O8.** `ari install --scope user` installs both:
  - a receipted global skill for Claude Code that teaches an agent how to work with ari;
  - the user-level hooks.

  Other agents get a skill only where the spike verified a real user location. Uninstall removes the skill byte for byte.
- **O9.** User hooks are session start only.

The design's opt-in `--guidance` block is replaced by the skill.

## Context

- `docs/agents-user-scope.md` (the spike) records the user hook files and the verified user skill locations:
  - `~/.claude/skills/<name>/SKILL.md`, under `CLAUDE_CONFIG_DIR` when that is set, for Claude Code;
  - `~/.agents/skills/<name>/SKILL.md` for Codex and Gemini CLI, and documented for Copilot CLI. Codex needs `name` and `description` front matter, as Claude Code does.
  - Cursor has no verified user skill location.
  - Cursor imports `~/.claude/settings.json`, so a Cursor user copy beside a Claude Code user copy runs the session start twice.
- `integrations/user-paths.ts` resolves `userHome`, `claudeHome` and the other homes, plus `userState` and `userReceipts`.
- `integrations/managed-file.ts`:
  - `installManagedFile` writes a `ManagedFile` and keeps a receipt `{original, installed}`;
  - `overlayView` previews writes without touching the disk;
  - `writeAtomically` resolves `canonicalPath`, so a write through a symbolic link replaces the target and keeps the link.
- `install-receipt.ts` `writeReceipt` already holds core's file lock per store.
- `commands/shared.ts` `requireOutsideRun` throws `_tag` `InsideRun`. `ari install --signing` is the precedent for a person-only apply (`InstallSigningNeedsTerminal`).
- Knowledge consulted:
  - a-new-ari-install-target-kind: a new project target kind must be wired through `apply.ts`, `self-check.ts`, `commands.ts` and `install-render.ts`. The user scope keeps its own row type and flow instead, so none of those project modules or their locked tests change.
  - the-command-drift-test-reads-every: every quoted `ari <word>` span in source is checked as a command. The skill text quotes only live commands with declared options, and prose that starts with "ari" is avoided.
  - the-uninstall-dry-run-plans-every: the preview runs every target on one overlay keyed by literal paths. Two user targets can name one file when a person links `~/.claude/skills` and `~/.agents/skills` together, so targets are de-duplicated by canonical path before the preview (see the decision), and the preview and the apply see the same targets.

## Options

1. **Route the user scope through the project planner** (`detectInstallState`, `planInstall`, `executePlan`):
   - every type (`TargetKind`, `PlannedTarget`, `InstallState`) gains user variants;
   - the planner needs a fake repository root;
   - per the knowledge entry, a new kind touches four project modules and their locked tests.

   That is a large blast radius for a flow that shares little: no config, AGENTS.md, git hooks, routing or signing.
2. **A separate user-scope flow, with a bespoke merge and its own JSON report:**
   - `ari install --scope user` branches early into its own command module and service;
   - it reuses `userHooksFile`, `installManagedFile`, `overlayView` and the check type.

   The project install is untouched except for a `scope` field on its report.
3. **A new command** (`ari setup`): this needs a new top-level name, and the design and the owner chose `--scope user` on install.

## Decision

Option 2.

**Command wiring (`commands/install*.ts`):**
- The arguments move to `install-args.ts`, so `install.ts` and `install-user.ts` share the type without an import cycle.
- `install` gains `--scope project|user`, parsed by `requireScope`.
- With `user`, `runInstall` hands off to `runUserInstall` (`install-user.ts`) before `projectRoot()`.
- The project report gains `scope: "project"`.

**Help text.** `help.test.ts` rejects the word "skill" in install's description, examples and option texts, so the `--scope` option says "agent guidance" and the user-facing word stays in the docs and the report.

**Conflicts.** With `--scope user`, these exit 2 with `_tag` `InstallScopeConflict`, before anything is read:
- `--git-hooks`, `--pack`, `--run-setup`, `--signing`;
- `--task-agent`, `--task-model`, `--review-agent`, `--review-model`.

`--hooks` stays allowed and means hooks only, with no skill.

**Guards, for apply only** (not `--dry-run` or `--check`):
1. `requireOutsideRun("ari install --scope user")`, which throws `InsideRun`.
2. Both stdin and stdout must be terminals; otherwise `Exit` with `_tag` `UserScopeNeedsTerminal`. With a terminal but without `--yes`:
   - an interactive session shows the plan and asks "Write these changes?";
   - JSON mode cannot ask, so it is a usage error that asks for `--yes` or `--dry-run`.

**Service `services/install/user-install.ts`:**
- **Agent selection:**
  - `--agent` names the agents.
  - Otherwise the agents are those whose binary is on PATH, found with `Bun.which` over `AGENT_BINARIES`, which is exported from `state.ts` and needs no `--version` subprocess. To them it adds the agents whose user file already holds ari's user entries (`userHooksInText`).
  - When claude is chosen, cursor is chosen, and `--agent` did not name both, cursor is dropped with a `hooks-twice` warning: it gets no row, and entries already in its file stay as they are. When both are named, cursor stays and the warning remains.
  - No agent at all is a usage error that suggests `--agent`.
- **Targets**, in a fixed order, each `{id, agent, kind: "hooks" | "skill", file (absolute), skip}`:
  - one `hooks:<agent>` per agent, in `USER_AGENTS` order;
  - unless `--hooks` is given, `skill:claude` when claude is chosen, and `skill:agents` when codex, gemini or copilot is.
  - A skill file that exists and lacks ari's skill marker is skipped. Its reason says ari did not write it, and the file is never touched.
  - When `skill:agents` resolves (`canonicalPath`) to the same file as `skill:claude`, because one skills directory links to the other, `skill:agents` is skipped with a reason that names the Claude Code file. Only one row writes the file and keeps its receipt, and the preview and the apply agree.
- **Execution** (`executeUserInstall(plan, mode)`):
  - Preview reads and writes an `overlayView` at base `/` with absolute files.
  - Each row carries:
    - `action` (`created`, `updated`, `unchanged`, `skipped`, `failed`, `pending`);
    - `link`, the resolved target when the path is a symbolic link;
    - `reason` and `hint`.
  - Preview also returns `files: {file, text}` for each changed file, which is the exact next text.
  - Apply first creates `~/.ari/receipts` (`withFileLock` does not create the parent directory), then runs `installManagedFile` for each target under `withFileLock(<receipts>/install)`, so two concurrent installs cannot interleave.
  - The first failure stops the rest as `pending`, as project install does.
- **Skill** (`services/install/user-skill.ts`):
  - one constant text: front matter `name: ari` and a short `description`, then a marker comment `<!-- ari:user-skill ... -->`, then the instructions;
  - a `ManagedFile` per location with receipts in `~/.ari/receipts/user-skills.json`, whose `remove` returns null because ari owns the whole file;
  - the text quotes only live commands and contains neither `SKILL_MARKER` nor an `ariadne*` name;
  - `USER_SKILLS = ["claude", "agents"]` with readers `{claude: [claude], agents: [codex, gemini, copilot]}`.
- **Manifest** (`~/.ari/user-install.json`):
  - written after a successful apply;
  - holds `{schema: 1, ariVersion, agents, skills, installedAt}`, where `agents` and `skills` are what the files hold after the apply;
  - validated by a banditypes schema on read (`readUserManifest`);
  - rewritten only when anything but `installedAt` differs, so a second apply changes no byte.
- **Self-check** after apply: every written hooks file holds ari's user entries again, and every skill file holds exactly the skill text. Each failure is an `InstallCheck` row.
- **Check:** `--check` is a dry run. When a row would change, it adds a failing `user install plan` check whose hint is `ari install --scope user --agent <list> --yes`, and exits 1.
- **Next steps:**
  - when the codex hooks row is created or updated, a note says Codex runs a new or changed hook only after the person reviews it in `/hooks`;
  - for every agent, a note says the session start runs in repositories that hold `.ari/`.

**Report (JSON)** at user scope:

```
{ scope: "user", home, check, dryRun, ok, upToDate, agents, targets, files, warnings, checks, next, manifest }
```

`files` is empty unless this is a dry run or a check. The human renderer (`install-user-render.ts`) prints the rows and, in a dry run, a line diff per changed file. An interactive session uses the same intro, note, confirm and outro steps as the project install.

**Undo commands** are left out of the rows here, because `ari uninstall --scope user --hooks` only exists after the next task. That task adds them.

**Docs:**
- `docs/reference.md` documents `--scope user`, its report and its guards.
- `README.md` gains a short paragraph.
- The package `AGENTS.md` names the user-scope modules.

## Acceptance criteria

- AC-1: `ari install --scope user --yes` in a terminal, outside git, with fake claude and codex on PATH:
  - writes the session-start entries to the home's `.claude/settings.json` and `.codex/hooks.json`;
  - writes the Claude skill and the `.agents` skill;
  - writes the receipts, then `~/.ari/user-install.json`, which reads back through its banditypes schema with schema, version, agents and skills;
  - changes no other file under the home and never writes `autoMemoryEnabled`;
  - names `/hooks` for Codex in the next steps.
- AC-2: Applying without a terminal fails with `UserScopeNeedsTerminal`, and inside `ARI_RUN` with `InsideRun`, both before any write. `--dry-run` and `--check` work without a terminal and inside a run.
- AC-3:
  - `--dry-run` writes nothing, and its `files` texts equal what the following apply writes, byte for byte.
  - A symbolic-link settings file is written through, keeps its link, and its row names the target.
  - A second apply is all `unchanged` and changes no byte.
  - Comments and indentation survive.
- AC-4:
  - The default agents are those on PATH plus those already installed.
  - Cursor is dropped with `hooks-twice` when claude is chosen, unless `--agent` names both, which keeps it and still warns. A dropped Cursor gets no row, and its file is left as it is.
  - `--hooks` writes no skill.
  - Two skill places that are linked to one file give one written row and one skipped row.
  - A foreign SKILL.md is skipped with a reason and left byte for byte.
- AC-5: With `--scope user`, each project-only flag exits 2 with `InstallScopeConflict` and writes nothing. An unknown scope exits 2.
- AC-6: `--check` exits 1 on drift, with the hint `ari install --scope user --agent <list> --yes`, and exits 0 once current.
- AC-7: The skill:
  - has `name: ari` front matter and a description;
  - teaches next, check, done, note, context and blocking a task;
  - says never to run the people-only commands;
  - has no 0.7 marker or name, so the leftover detection ignores it;
  - names only live commands, which command-drift checks.
- AC-8: The project install changes only by the added `scope: "project"` field. The existing install, uninstall and help tests pass. `install-paths.test.ts` changes only to expect the new key and to drop its unknown-option row for `--scope user`.

## Scope

**Changed:**
- `packages/ariadne/src/commands/install.ts`: the scope flag, the hand-off, and the report field.
- New files:
  - `src/commands/install-args.ts`, `src/commands/install-user.ts` and `src/commands/install-user-render.ts`;
  - `src/services/install/user-install.ts`, `src/services/install/user-skill.ts` and `src/services/install/user-manifest.ts`;
  - `tests/cli/install-user.test.ts` and `tests/helpers/user-scope.ts`.
- `src/commands/install-render.ts`: the `scope` field in `InstallReport`.
- `src/services/install/state.ts`: exports `AGENT_BINARIES`.
- `tests/cli/install-paths.test.ts`:
  - its pinned key list of the project report gains `scope`;
  - its row that expected `ari install --scope user --yes` to be an unknown option is removed, because the option now exists. The user-scope tests cover the option, including the refusal without a terminal.
- `README.md`, `docs/reference.md` and the package `AGENTS.md`.

**Left alone:**
- `services/hooks/*`, apart from reading `user-hooks.ts`;
- the project planner and apply (`planner.ts`, `apply.ts`, `self-check.ts`, `commands.ts`);
- uninstall (the next task);
- doctor, the update check and the shell deny list (later steps).

## Risks and open questions

- **Missing approve commands.** The owner's skill wording names `ari propose` and an approve inbox. Neither command exists on this branch, and command-drift would fail on them. The skill teaches what exists now (blocking a task for a person), and the approve redesign must extend `user-skill.ts` when those commands land.
- **Copilot location.** Copilot reading `~/.agents/skills` is documented but not run-verified. The file is harmless if Copilot ignores it.
- **Shell deny list.** An agent with a terminal could still run the apply. Adding `ari install --scope user` to the machine-wide shell deny list is the later people-only task.
- **Two writers.** Concurrent installs are serialised by the lock. A person editing a settings file while ari writes it is the same risk as the project install.
- **Deviations in the implementation.**
  - Each entry of `files` also carries `diff`, the line diff that the human dry run prints, so the renderer needs no second read.
  - `manifest` in the report is `{file, action}`; a dry run reports `pending` when the manifest would change, because `installedAt` cannot be predicted, so the manifest is never among `files`.
  - The `--check` hint keeps `--hooks` when it was given, so the command it names installs what was checked.
  - An explicit `--agent cursor` with Claude Code's user entries already installed also keeps Cursor and warns `hooks-twice`; only a Cursor that was found, not named, is dropped.
  - The skill marker is `<!-- ari:user-skill -->`, which names no command, so it never has to change when the uninstall gains user-scope rows.
  - After the first review: a target that fails while ari plans a real apply turns every row that would have changed into `pending`, as the project install does; the manifest counts as drift in `upToDate` and `--check`; a linked skill place behind a skipped Claude Code row repeats that row's reason; and the report warns `home-repository` when the home directory is a git repository, because `~/.ari` then makes the project finder take the home for an ari project. The finder itself (`services/hooks/projects.ts`) lies outside this task's scope, so that root cause is a follow-up.
