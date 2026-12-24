# Uninstall ari's user-scope hooks, skill and manifest byte for byte

## Problem

`ari install --scope user` (the previous task) writes, for each chosen agent:

- ari's session start entries into the agent's user settings file, with receipts in `~/.ari/receipts/user-hooks.json`;
- the `ari` skill into `~/.claude/skills/ari/SKILL.md` and `~/.agents/skills/ari/SKILL.md`, with receipts in `~/.ari/receipts/user-skills.json`;
- the manifest `~/.ari/user-install.json`.

Owner decision O8 says the uninstall removes them byte for byte. Today `ari uninstall --scope user` knows only what ari 0.7 left in the home directory (its MCP entries and skills), and it refuses `--hooks` at user scope with "--hooks and --git-hooks belong to a repository". A person therefore has no way to take the user install back, and the user install's rows carry no undo command.

## Context

- `services/uninstall/plan.ts` plans targets per kind and agent; `USER_KINDS` is `["skill", "mcp"]`, and `requireScopeFits` rejects `hooks` and `git` at user scope. An agent named in `--agent` gets a target even when nothing is installed, which reports an `unchanged` row.
- `services/uninstall/execute.ts` previews every target on one overlay (`overlayView`) and applies on disk. Rows are `UninstallRow` with `action` `removed`, `restored`, `unchanged`, `skipped` or `failed`, and user-scope files are shown as `~/<path>` through `displayPath`.
- `integrations/managed-file.ts` `removeManagedFile` restores a file from its receipt when the file is still what ari wrote, removes only ari's entries when it changed, deletes a file that ari created, and drops the receipt with `forget`. `linkSafeView` removes a path without following a link; `diskView` writes through one.
- `hooks/user-hooks.ts` `userHooksFile(agent)` is the `ManagedFile` of an agent's user hooks; its `remove` keeps everything but ari's user entries, and deletes Copilot's own `~/.copilot/hooks/ari.json` once no hook is left.
- `install/user-skill.ts` `userSkillFile(skill)` is the `ManagedFile` of a skill place; its `managed` is the marker `<!-- ari:user-skill -->`, and its path has a canonical directory, so two places linked to one directory give one path.
- `install/user-manifest.ts` reads and writes the manifest, and `install/user-install.ts` `userInstallation` lists what the files hold.
- `tests/cli/help.test.ts` requires uninstall's `--mcp`, `--skills` and `--scope` descriptions to name ari 0.7, and forbids the word skill in every other option text. `tests/cli/uninstall.test.ts` pins that `--scope user --hooks` is a usage error.
- Knowledge consulted:
  - the-uninstall-dry-run-plans-every: the preview runs every target on one overlay keyed by literal paths, so the user targets must preview on that same overlay and be de-duplicated by canonical path, or a dry run and the real run disagree.
  - a-new-ari-install-target-kind: a new kind in the project flow must be wired through several modules; the user rows keep their own small module instead.

## Options

1. **A separate `ari uninstall --scope user` path in its own command.** It duplicates the plan, preview, confirmation and report of `ari uninstall`, and a person would need two commands to clean the home directory (the 0.7 cleanup and the new one).
2. **Extend the user scope of the existing uninstall.** Add a `user-skill` kind and user-scope `hooks` targets to the plan, a small module `services/uninstall/user.ts` that previews and applies them on the shared overlay, and a `manifest` row at the end. The 0.7 targets, the project scope and the report shape stay as they are.
3. **Remove everything through the manifest only.** The manifest lists agents and skill places, but receipts and markers are the source of truth for what ari wrote; a lost or stale manifest would leave files behind.

## Decision

Option 2.

**Selection (`commands/uninstall.ts`, `services/uninstall/plan.ts`):**
- `UninstallKind` gains `user-skill`; `UninstallRowKind` gains `manifest`; `UninstallTarget` gains an optional `skill` (the place: `claude` or `agents`).
- `--skills` selects `skill` and `user-skill`; `--hooks` selects `hooks`; at user scope `requireScopeFits` rejects only `--git-hooks`: "--git-hooks belongs to a repository, so it cannot go with --scope user".
- `USER_KINDS` becomes `["user-skill", "hooks", "skill", "mcp"]`, newest layer first.
- The descriptions of `--scope` and `--skills` say that the user scope also covers ari's user hook and skill, and both still name ari 0.7.

**Survey (`services/uninstall/user.ts`), taken once before any target runs, in the preview and the real run alike:**
- For each agent: whether its user file holds ari's user entries, cannot be read or parsed, or holds none, and whether a receipt names it.
- For each skill place: its path (`userSkillPath`), whether something exists there, whether `SKILL.md` itself is a symbolic link, whether the text read through it holds ari's marker (`held`), the text, the receipt, and the real path behind it (`canonicalPath`).
- The manifest, read through its banditypes schema.
Every decision about the user rows and the manifest comes from this survey and the planned rows, never from a read made after a removal, so a dry run and the real run that follows give the same rows whichever way the links point.

**User targets (`services/uninstall/plan.ts`, with the helpers in `user.ts`):**
- A user hooks target exists for each agent (in removal order) whose user file holds ari's user entries or has a receipt, or, when both `--agent` and `--hooks` are given, for each named agent, which then reports `unchanged`.
- A user skill target exists for each place whose file holds ari's marker or has a receipt, and, with `--agent`, only for a place that a named agent reads (`USER_SKILL_READERS`).
- Only when both places are targets of this run and share one path (equal `userSkillPath`, because one skills directory links to the other), the agents place is `skipped` with a reason that names the Claude Code row. When only one place is selected, it is removed like any other, so a row's undo command works on its own.
- No user target exists for an agent or place that ari never wrote, so the existing 0.7 pins (`--scope user --agent codex`) keep their rows.

**Execution (in `execute.ts`, delegating to `user.ts`):**
- Hooks: `removeManagedFile(userHooksFile(agent), view, false)` on the preview overlay for the row; the apply runs it again on `diskView` with `forget`, so a link is written through and kept and the receipt is dropped. Settings files are never links to each other's place, and the survey still records their state for the manifest.
- Skill, decided from the survey:
  - `SKILL.md` is a link: only the link goes, through `removeManagedLink` with the surveyed `held` on `linkSafeView`, as for ari 0.7's skills, so nothing behind it changes; the place it points to has its own row when it is selected. This works in both directions: a link to a file that an earlier row removed is still removed, because `held` was surveyed before.
  - Nothing exists but a receipt does: `unchanged`, and the apply drops the receipt.
  - A file without the marker but with a receipt: the person rewrote it as their own, so the row is `skipped` with "it no longer holds ari's marker, so it is yours now and stays", and the apply drops that receipt.
  - A file with the marker whose text is neither ari's current text nor the text of its receipt: the person changed it, so the row is `skipped` with "it changed after ari wrote it, so it stays; delete it yourself", and the receipt stays.
  - Otherwise `removeManagedFile` deletes it and drops the receipt.
  - After a removal the apply removes the place's `ari` directory when it is empty, and nothing above it.
- The applies of user targets run under `~/.ari/receipts/install.lock` when that directory exists, the lock that the user install holds.
- One key per file in the preview. At user scope the preview overlay is wrapped so that every read, write and removal is keyed by the file's canonical directory plus its name, the key that `userHookPath` and `userSkillPath` already use. ari 0.7's MCP entry in `~/.gemini/settings.json` and Gemini's user hook then share one key even when `~/.gemini` or the home directory is reached through a link, so the preview sees the hooks gone before it plans the MCP row, as the real run does. Only the directory is resolved, never the file, so a `SKILL.md` that is a link keeps its own key.
- Manifest: after the targets, when the survey found `~/.ari/user-install.json`, ari works out what is still installed from the survey and the rows:
  - an agent with a user hooks row remains when that row `failed`; an agent without one remains when the survey found ari's user entries, or found its file unreadable while the manifest lists it or a receipt names it;
  - the real files that this run deletes are those of the removed skill rows that are not links; a place with a row remains when the row `failed`, or was `skipped` while its file holds the marker and its real file is not deleted; a place without a row remains when its surveyed text holds the marker and its real file is not deleted.
  Nothing left: a `removed` row, and the apply deletes the file. Less than the manifest lists: a `restored` row with the detail "it now lists only what is still installed", and the apply rewrites `agents` and `skills`, keeping `ariVersion` and `installedAt`. Otherwise no row.
- User rows show `~/<path>` for a file under the home directory and the absolute path otherwise (a `CLAUDE_CONFIG_DIR` elsewhere).

**Undo on the user install rows (`install-user.ts`, `user-install.ts`):** each `created`, `updated` or `unchanged` row of a real apply gets `undo`: `ari uninstall --scope user --agent <agent> --hooks` for hooks, and `ari uninstall --scope user --agent <chosen agents that read the place> --skills` for a skill place; skipped, failed and pending rows and every dry-run row get `null`. The text renderer prints a "To undo" block after a real apply.

**Docs:** `docs/reference.md` (the uninstall section and the user install's undo), `README.md` (one sentence) and the package `AGENTS.md` (the new module). Both README and reference say that `--skills --scope user`, the command that ari gives for cleaning up ari 0.7's user skills, now also removes ari's own user skill, and that `ari install --scope user` puts it back.

## Acceptance criteria

- AC-1: Installing at user scope for claude and codex and then running `ari uninstall --scope user --yes` outside git restores pre-existing settings byte for byte, removes what ari created, the empty `ari` skill directories and the manifest, and drops the receipts; the report has a hooks row per agent, a user-skill row per place and a manifest row.
- AC-2: A settings file that gained a key keeps it and loses only ari's entries; an edited ari skill, with or without the marker, is skipped with a reason and kept; a foreign SKILL.md gets no row; a linked settings file is restored through its link.
- AC-3: `--hooks` and `--skills` select their layers, `--agent` limits hooks and skill places, a partial uninstall rewrites the manifest (`restored`), and only the last one removes it.
- AC-4: `--dry-run` writes nothing and gives the rows of the real run, also with a linked `~/.gemini` that holds both Gemini's user hook and ari 0.7's MCP entry, and with a `SKILL.md` that links to the other place in either direction; `--git-hooks --scope user` exits 2; `ARI_RUN` refuses with `InsideRun` before any write.
- AC-5: Installed user install rows carry `undo`, null for the others and in a dry run, and each undo command removes exactly its piece.
- AC-6: The 0.7 flags still name ari 0.7, no other option names a skill, the existing uninstall, 0.7 skill, legacy and help tests pass with only the `--scope user --hooks` pin changed, and the docs name live commands only.

## Scope

**Changed:**
- `src/commands/uninstall.ts`: the kinds of `--skills`, the option descriptions, the user rows' kept list.
- `src/commands/uninstall-render.ts`: labels for `user-skill` and `manifest` rows.
- `src/services/uninstall/types.ts`, `plan.ts`, `execute.ts`, and the new `user.ts`.
- `src/services/install/user-install.ts`: `undo` on rows and a reader-based `userInstallation`.
- `src/commands/install-user.ts` and `install-user-render.ts`: undo in the report and the text.
- Tests: the new `tests/cli/uninstall-user.test.ts`; `tests/cli/install-user.test.ts` for undo; `tests/helpers/user-scope.ts` for an uninstall helper; `tests/cli/uninstall.test.ts` only for the `--scope user --hooks` pin, which becomes `--scope user --git-hooks`.
- `README.md`, `docs/reference.md`, `AGENTS.md`.

**Left alone:** `hooks/user-hooks.ts`, `integrations/managed-file.ts` and `legacy/skills.ts` (locked), the project-scope uninstall, the 0.7 cleanup, doctor (its receipts check does not read the user stores yet; a later step), and the user install's behaviour apart from `undo`.

## Risks and open questions

- **An edited skill.** Deleting a skill that the person edited would lose the edit, so it is kept and skipped; the person deletes it by hand. A skill written by an older ari still matches its receipt and goes.
- **A SKILL.md that is a link.** It is removed as a link, so the file behind it stays with ari's text; that mirrors the 0.7 skill rule that nothing behind a link changes.
- **`--skills --scope user` reaches the new skill.** Doctor, the suggest hook, the install warnings and the retired-command hints give the 0.7 cleanup with `--skills --scope user`. After a user install that command also removes ari's own skill, as AC-3 requires. Those hint texts lie outside this task's scope, so the docs say it, and `ari install --scope user` restores the skill. A follow-up can make the 0.7 hints name a narrower command.
- **The receipt stores stay.** After the last removal `user-hooks.json` and `user-skills.json` hold `{}`; `~/.ari` is in the kept list already.
- **Directories that the install created** (`~/.claude/skills`, `~/.codex`, `~/.agents/skills`) stay when they are empty, apart from the `ari` skill directory; removing parents could remove a directory that another tool expects.
