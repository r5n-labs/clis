# Clear the user state in ~/.ari when the last user target goes

## Problem

The feature's design (section 4, the user-scope uninstall) says that when no user target remains, the uninstall removes `user-install.json`, `update.json`, `update.lock`, `notices.json` and `seen.json`, deletes the `updates` key from `cli-state.json`, and keeps only `~/.ari/trust/`. The two lanes each did their half: the user-scope lane removes the manifest only, and the update lane, built beside it, added the cache, its lock and the `updates` key without touching the uninstall. After a full user-scope uninstall, `~/.ari` still holds the update cache, the notices shown, the liveness record and the notify switch.

## Context

- `services/uninstall/user.ts` `manifestOutcome` decides the manifest row from a survey taken before any target ran: `removed` when no agent and no skill place remains, `restored` with the remaining lists otherwise, or nothing. It writes under `~/.ari/receipts/install.lock` (`underLock`) and only in `apply` mode; `execute.ts` `manifestRows` turns its result into one row of kind `manifest` and turns an exception into a `failed` row with a reason and a retry hint.
- The state files and their owners: `update/cache.ts` (`CACHE_FILE` `update.json`, `LOCK_FILE` `update.lock`), `hooks/notice.ts` (`notices.json`, a private constant), `hooks/user-scope.ts` (`seen.json`, a private constant), and `update/enabled.ts` (`STATE_FILE` `cli-state.json`, `NOTIFY_KEY` `updates`). `cli-state.json` is core's `ConfigManager` file for `AriadneState`, which holds only `updates`; `ConfigManager.delete` takes `<path>.lock` while it saves.
- `uninstall/kept.ts` `USER_KEPT` names `~/.ari` with the trust records and the receipts.
- `tests/cli/uninstall-user.test.ts` pins the rows by kind, agent, file and action, and the first test checks that the home directory comes back byte for byte apart from the receipts; its fixtures write none of the state files.
- Owner decision O8: uninstall removes what the user-scope install wrote, byte for byte; O11: otherwise the design's default.
- Knowledge consulted:
  - the-claude-review-agent-sometimes-prints: a review answer with prose before its verdict needs only another `ari check`.

## Options

1. **Clear the state inside `manifestOutcome`, before the manifest goes.** A new `uninstall/user-state.ts` lists what exists (`userStateFiles`) and removes it (`clearUserState`). `manifestOutcome` takes the list in both modes, puts it in the row's `detail` as `with the user state: <names>`, and in apply mode clears it under the same lock before it removes the manifest. A removal that throws leaves the manifest in place, so the row fails and a later run retries. Cost: the owners export their file names; no new row kind, so the JSON shape and the renderers stay as they are.
2. **A new row kind `user-state`.** Cost: the row kinds, the reference's kind list, the text renderer and every pinned row list change for what is one step of the manifest's removal.
3. **Leave the state, and only extend the kept list.** Cost: the design's clean uninstall is not delivered, and the notify switch outlives the install it belonged to.

## Decision

Option 1. The state belongs to the user install's lifetime, so it goes exactly when the manifest goes, in the same row, under the same lock, with the dry run naming the same files. Details:

- Files, in this order: `update.json`, `update.lock`, `notices.json`, `seen.json`, each named in the detail as `~/.ari/<file>` only when it exists; then `cli-state.json`: when it holds the `updates` key, the detail adds `the updates key of ~/.ari/cli-state.json`, and apply deletes the key through `ConfigManager` and removes the file when no key remains. A `cli-state.json` that cannot be parsed counts as no key and stays.
- A removal uses `rmSync(path, { force: true })`, so a file that vanished meanwhile is no error, while a directory in its place throws, which fails the row and keeps the manifest.
- `trust/` and `receipts/` stay; `USER_KEPT` says so: "~/.ari: the trust records and the receipts of anything still installed".

## Acceptance criteria

- AC-1: With no user target left, the manifest row is `removed` and the update cache, its lock, `notices.json`, `seen.json` and the `updates` key (with `cli-state.json` when nothing else is in it) go too; the detail names only what existed and is null when nothing did; `trust/` and the receipts stay.
- AC-2: A dry run reports the same rows and details and changes nothing; a partial uninstall and an uninstall without a user install leave the state untouched.
- AC-3: A state file that cannot be removed fails the manifest row with a reason and a hint, keeps `user-install.json`, and exits 1, so the next run retries.
- AC-4: docs/reference.md and docs/design.md say what the user-scope uninstall clears and keeps, the kept list names the trust records and receipts, and the drift, agents-block and help tests pass.

## Scope

- Code: `services/uninstall/user.ts`, a new `services/uninstall/user-state.ts`, `services/uninstall/kept.ts`; exports only in `update/cache.ts`, `update/enabled.ts`, `hooks/notice.ts` and `hooks/user-scope.ts`.
- Tests: a new `tests/cli/uninstall-user-state.test.ts` that installs at user scope in a fake home, writes the state files and runs the uninstall from a fake terminal (no network: the update check stays off); the existing uninstall, user uninstall and user install tests stay green.
- Docs: the uninstall section of `docs/reference.md` and the user-scope part of `docs/design.md`.
- Left alone: the project-scope uninstall, `~/.ari/trust/` (owned by approve) and the receipts.

## Risks and open questions

- Deleting the `updates` key turns the notices back on for a person who keeps project installs after removing the user install. The design chooses a clean `~/.ari`; the detail names the key, so the person sees it go and can run `ari update --notify off` again.
- A detached refresh that is running while the uninstall removes `update.lock` and `update.json` can write the cache again when it finishes; that cache is harmless and the next uninstall would not see it without a manifest. This is accepted.
