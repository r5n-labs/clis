# Deliver the update notice through the setup check

## Problem

Owner decision O10 asks for an update notice at session start in `.ari` repositories, in plain `ari` and in `ari doctor`. The update check and the file-only setup check were built on two branches and merged side by side, so today:

- the session start prints the setup check's `Setup:` line after the next action and, separately, the update check's own `Setup: Ariadne <latest> is available ...` line among the import lines. With an outdated project hook and a newer release the model gets two `Setup:` lines, and the second one has no full stop and no `(N more)` tail;
- the person never sees the update notice: only the setup check's first finding reaches `systemMessage`, and the update line is not a finding;
- bare `ari` builds its update row from its own call, beside the setup check's user row;
- `ari update --apply` decides whether to continue into `ari install --scope user` from a file name of its own (`MANIFEST_FILE` in `update/apply.ts`) instead of the install's `userManifestPath`.

## Context

- `services/setup-check/check.ts` `SETUP_PROBES` is the one ordered probe list. The session start runs it for its host at `ALL_SETUP`, and bare `ari` (`suggest.ts` `userRow`) and doctor's `user setup` check (`doctor/user-setup.ts`) run it at `USER_SETUP`. The previous task's AC-5 promised that the update notice would join as a later probe without touching the session start, the suggestions or doctor.
- `setup-check/text.ts` builds the model line `Setup: <problem>; ask the person to run '<command>'.` with ` (N more: 'ari doctor')`, and the person notice `ari: <problem>. Run '<command>'.`, keyed by the repository root for project findings and by the text alone otherwise. `hooks/notice.ts` shows a notice at most once in 24 hours through `~/.ari/notices.json`.
- `services/update/notice.ts` `updateNotice(current, env)` reads only the cache and the switches (`enabled.ts` `checkOff`: `ARI_UPDATE_CHECK=0`, `NO_UPDATE_NOTIFIER`, `CI`, `ARI_RUN`, `updates: "off"`), with its own size cap. `refresh.ts` `refreshWhenStale` starts the detached refresh; only the session start may call it.
- `doctor/update.ts` `checkUpdate` reports an `ari update` check (warn with the date it was checked, or ok when the cached release is not newer); `tests/cli/update.test.ts` pins it.
- The design file of this feature orders the update probe seventh, after the git hooks, with the command `ari update`; owner decision O10 makes the applying command `ari update --apply`, which the update branch already uses.
- Knowledge consulted:
  - the-claude-review-agent-sometimes-prints: a review that prints prose before its verdict needs only another `ari check`.
  - bun-s-toequal-is-typed-against: use `toMatchObject` with asymmetric matchers in the new tests.

## Options

1. **A third probe scope, `update`.** `UPDATE_PROBE` (scope `update`) joins the end of `SETUP_PROBES`. `ALL_SETUP` becomes `user`, `project`, `update`; `USER_SETUP` stays `user`, so doctor's `user setup` check is unchanged and doctor keeps its fuller `ari update` check (it carries the checked date and an ok state the setup check has no shape for). Bare `ari` runs `user` and `update` and keeps the first finding of each scope, so it still shows at most one global setup row and one update row. The notice key stays global for every non-project finding. Cost: one more scope value and a small change in `suggest.ts`.
2. **Scope `user` with an id filter.** The update probe is a user finding, and doctor's `user setup` filters it out by id while bare `ari` picks it out by id. Cost: two id checks that each consumer has to know about, and bare `ari` loses the update row whenever a user hook problem comes first unless it filters too.
3. **Leave the session start's own line and add a notice beside it.** Cost: two `Setup:` lines stay, a second notice channel appears next to `hooks/notice.ts`, and the probe order of the design is not followed.

## Decision

Option 1. The scope is what each consumer already selects by, so no consumer learns an id, the session start needs no update-specific code for the line or the notice, and doctor stays byte-for-byte what the update branch pinned. Concretely:

- `setup-check/update.ts` holds `UPDATE_PROBE` (`id: "update"`, `scope: "update"`): `updateNotice(version, input.env)` becomes one finding with `availableText(notice)` as the problem and `notice.command` (`ari update --apply`) as the command. It reads through the update cache's own capped reader, not the setup reader's budget, because the cache file is ari's own and capped already.
- `SetupScope` gains `update`; `ALL_SETUP` lists it; a new `HELP_SETUP` lists `user` and `update`.
- `setupNotice` keys by the repository root only for `project` findings, so the update notice is shown once a day across repositories.
- `hooks/session-start.ts` drops `sessionUpdateLines`; `update/session.ts` becomes `startUpdateRefresh(warnings)`, which only starts the refresh and records a warning when it cannot, and the session start calls it outside an unattended run. `sessionLine` goes.
- `suggest.ts` replaces `userRow` and `updateRow` with one call at `HELP_SETUP` that keeps the first finding of each scope, in probe order.
- `update/apply.ts` `userInstallPresent` reads `userManifestPath(env)`; `MANIFEST_FILE` goes.

## Acceptance criteria

- AC-1: In an ari repository a newer cached release is the last setup problem at session start: alone it gives one line `Setup: Ariadne <latest> is available (this is <current>); ask the person to run 'ari update --apply'.` between the next action and the rules and, for Claude Code, Codex CLI and Gemini CLI, the notice `ari: Ariadne <latest> is available (this is <current>). Run 'ari update --apply'.` at most once in 24 hours under a key that does not name the repository; with another problem the model gets only that problem's line with ` (1 more: 'ari doctor')`.
- AC-2: The session start still starts the detached refresh for a stale cache without waiting for it; a repository without `.ari`, `ARI_RUN`, `ARI_UPDATE_CHECK=0`, `NO_UPDATE_NOTIFIER`, `CI` and `ari update --notify off` give no update line and no notice, and the refresh and the cache behave as before.
- AC-3: Bare `ari` takes its rows from the same setup check, at most one user setup row and one update row, from files only; `ari doctor` reports the update only in its `ari update` check, never inside `user setup`, and a newer release alone adds no `user setup` check.
- AC-4: `ari update --apply` continues into the user-scope install exactly when the install's own manifest exists, read through `userManifestPath`; the docs describe the update notice as the last probe, and the drift, agents-block, help and source-guard tests pass.

## Scope

- Code: `services/setup-check/` (types, check, text and the new `update.ts`), `services/update/session.ts`, `notice.ts` (drop `sessionLine`) and `apply.ts`, `services/hooks/session-start.ts`, `services/suggest.ts`. `doctor/run.ts`, `doctor/update.ts`, `doctor/user-setup.ts` and `commands/update.ts` are in scope only in case an import moves; their behaviour stays.
- Tests: a new `tests/hooks/setup-check-update.test.ts` that drives `ari hook <agent> session-start`, `ari --help --json` and `ari doctor --json` with a cache fixture and no network (the fake registry is never asked); the existing update, setup-check, session-start, suggestions, doctor, drift, agents-block, help and source-guard tests stay green, with any pinned text that moves updated within this scope.
- Docs: README, `docs/reference.md`, `docs/design.md` and `AGENTS.md` describe the update notice as the last setup probe.
- Left alone: the shell deny list for `ari update --apply` and the clean-up of `~/.ari` by `ari uninstall --scope user`, which are follow-up tasks.

## Risks and open questions

- The update line moves from the end of the session-start text to the setup position after the next action. Existing tests assert with `toContain`, so they hold; any agent text that relied on its old position has none to rely on.
- The person now sees the update notice once a day in Claude Code, Codex CLI and Gemini CLI. This is what the design asks for; `ari update --notify off` and `NO_UPDATE_NOTIFIER` still turn it off.
- When another setup problem comes first, the person's notice names that problem and the update waits until it is fixed; bare `ari` and doctor still show the update. This follows the design's priority order.
