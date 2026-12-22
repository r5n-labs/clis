# Cached update check, ari update and ari update --apply

## Problem

A person who installed ari globally learns about a new release only by reading npm. Nothing tells them, and nothing helps them update: they have to remember which package manager installed ari and type its global install command. After the user-scope install lands, an update also leaves the user hooks of the old version in the agents' homes until the person runs the user install again.

The owner decided (O10):

- a cached daily check of the npm dist-tags;
- a notice at session start in `.ari` repositories, in plain `ari` and in `ari doctor`;
- `ari update --apply`, terminal only, which updates through the package manager that installed ari and then continues into a previewed `ari install` at user scope;
- no automatic updates, and no network in tests.

This is a side lane: another agent builds the user-scope install, uninstall and the setup check at the same time. The update code must stay in its own modules with small additions to session start, suggest and doctor, and `--apply` must reach the install by starting a process, not by importing it.

## Context

- **Session start.** `services/hooks/session-start.ts` `sessionStartText` builds the session text of a governed repository from parts, each through `attemptPart` or a try block, so one failing part drops only itself. The fixed part ends with the import hint lines from `importPart`, which already skips itself inside `ARI_RUN`. `policy.ts` calls it only for a project with a workspace, so a repository without `.ari` never reaches it.
- **Suggest.** `services/suggest.ts` is core's synchronous suggest hook: local files only, no process, no network, at most three rows (`MAX_SUGGESTIONS`). The rows are concatenated in priority order and de-duplicated by command.
- **Doctor.** `services/doctor/run.ts` starts with the `ari on PATH` and `git on PATH` checks, both inside and outside a repository. `docs/reference.md` promises that doctor "reads the setup and writes nothing". `tests/cli/doctor.test.ts` pins the exact list of check names.
- **Helpers to reuse:**
  - `services/run-worker-process.ts` `selfArgv(args)` gives the argv that starts this ari again (`process.execPath`, the runtime flags, `process.argv[1]`).
  - `services/agent-process.ts` `minimalEnvironment(names)` copies `HOME`, `PATH` and the other base variables plus the named ones, never `ARI_RUN`.
  - `services/run-marker.ts` `insideRun`.
  - `integrations/user-paths.ts` `userState(env)` resolves `~/.ari` through `HOME`.
  - `store.ts` `writeAtomically`.
  - core's `acquireLockFile` and `releaseLockFile` (a lock file with an owner token, stale takeover through `isStale`).
- **Configuration.** `define-command.ts` declares `AriadneState = Record<string, never>`, so core serves `~/.ari/cli-state.json` through `ctx.config` (`os.homedir()`, which honours `HOME`).
- **Install hints.** `install/self-check.ts` has `INSTALL_HINT` ("Install ari globally (bun add -g @r5n/ariadne), then run 'ari install' again"), pinned by `tests/cli/install.test.ts`. `doctor/executable.ts` has `INSTALL_COMMAND` (`bun add -g @r5n/ariadne`).
- **Tests.**
  - The root `test-setup.ts` and `tests/helpers/cli.ts` `cliEnv` already set `ARI_UPDATE_CHECK=0`, so every existing test stays off the network and its output does not change.
  - `cliEnv` points `HOME` at a fixture.
  - `tests/helpers/terminal-entry.ts` fakes a terminal by setting `isTTY` before it imports `src/cli.ts`.
- **The user install** of the parallel lane writes its manifest to `~/.ari/user-install.json` (its design, `.ari/designs/install-ari-s-session-start-hooks-and-skill.md`).
- **Knowledge consulted:**
  - the-command-drift-test-reads-every: every quoted span in source and docs that starts with `ari <word>` must be a live command with declared options. Until the parallel lane lands, `install` has no `--scope` option, so neither source nor docs may quote `ari install --scope user`. They name it as `install --scope user`, or describe the user-scope install in words.
  - an-ari-note-or-commit-message: commit text must avoid the words of people-only commands.

## Options

1. **Check in-process, synchronously, at session start**, with a short timeout.
   - Simple.
   - It adds up to the timeout to every session start whose cache is stale.
   - A slow registry blocks the agent.
   - Two concurrent sessions both fetch.
2. **A detached child that refreshes the cache**, behind a try-lock, with the attempt stamped before the child starts. Session start, doctor and suggest only read the cache.
   - Session start never waits.
   - Concurrent starts cost one request.
   - A dead child costs nothing more than a failure: its stamp already records one, so the next attempt waits 6 h.
   - It costs a process start about once a day.
3. **No automatic check, only `ari update`.** This misses O10's notice, because the person has to remember to ask.

For updating:

- **(a) Detect the package manager from the real path of the running entry.** The path tells which global store holds it.
- **(b) Always use bun**, as the README does. This breaks for people who installed with npm, pnpm or yarn, and it can leave two copies on `PATH`.

## Decision

Option 2 for the check and (a) for the update.

**Modules (`services/update/`):**

- `registry.ts` is the only `fetch(` in `src`.
  - Request: `GET <registry>/-/package/@r5n%2fariadne/dist-tags` with the single header `User-Agent: ari-update-check`.
  - Limits: `AbortSignal.timeout(3000)` and a streamed body cap of 64 KiB.
  - The body must be a JSON object of strings (banditypes `record(string())`), and `latest` must be strict semver. `next` is kept only when it is semver.
  - The registry is `ARI_UPDATE_REGISTRY`, else `npm_config_registry`, else `https://registry.npmjs.org/`, and must be http or https.
  - `registryUrl(env)` drops any user name, password, query and fragment from the URL before anything uses it. The request, the cache and every `reason` carry only the stripped origin and path, so a token embedded in `npm_config_registry` is never sent, stored or printed. The dist-tags endpoint is public and needs no credentials.
  - Every failure is a value `{ kind: "failed", reason }` and never a throw. That covers an unreachable host, an HTTP status, an oversized, non-JSON or non-semver body, and a bad URL.
- `cache.ts` keeps `~/.ari/update.json`: `{ schema: 1, attemptedAt, checkedAt | null, registry, latest | null, next | null, failure | null }`.
  - It is validated with banditypes on read; an unreadable or invalid file reads as no cache.
  - It is written with `writeAtomically`.
  - `isStale(cache, registry, now)`: no cache, a different registry, an `attemptedAt` in the future (a clock that was set back), `now - attemptedAt >= 24 h` after a success, or `>= 6 h` after a failure.
- `version.ts`: `isSemver`, `isPrerelease` and `newestRelease(current, tags)`.
  - A stable running version considers only a stable `latest`.
  - A pre-release running version takes the newer of `latest` and `next`.
  - `updateAvailable` holds when `Bun.semver.order(candidate, current) === 1`.
- `enabled.ts` `checkOff(env)` returns the reason the automatic check is off, or null. The check is off with:
  - `ARI_UPDATE_CHECK=0`;
  - a non-empty `NO_UPDATE_NOTIFIER`;
  - `CI` set to anything but empty, `0` or `false`;
  - `insideRun`;
  - `updates: "off"` in `~/.ari/cli-state.json`, read directly with a 64 KiB cap, where an unreadable file counts as on.
- `refresh.ts` `refreshWhenStale(env)`, called only by session start:
  1. Return when the check is off or the cache is fresh.
  2. Create `~/.ari` (recursive), because core's lock file needs its directory. Then try `~/.ari/update.lock` once with core's `acquireLockFile`: a random owner, `timeoutMs: 0`, stale after 60 s.
  3. Under the lock, read the cache again and return, releasing the lock, if it became fresh.
  4. Stamp the cache with `attemptedAt`, the current registry and the failure "the refresh did not finish". It keeps `latest`, `next` and `checkedAt` only when the registry is unchanged, so a notice never names a version from another registry.
  5. Spawn `selfArgv(["update", "--json"])`:
     - detached, with every stdio ignored, then `unref()`;
     - with `minimalEnvironment` plus the registry and proxy variables and `ARI_UPDATE_LOCK=<owner>`.

  The child is the ordinary `ari update`. It fetches, writes the cache, and releases the lock only while it still holds that owner. When the spawn throws, the parent releases the lock itself.

  Because the stamp is written before the child starts, a hook that has exited without `update.json` or `update.lock` provably started no child. The tests use that instead of waiting.
- `notice.ts` `updateNotice(current, env)` reads only the cache. When the check is on, the cache's registry is the current one and the cache names a newer release, it returns `{ latest, current, command: "ari update --apply" }`. A cache from another registry gives no notice.
- `installer.ts` handles the install method:
  - `installMethod(path)` maps the real path of `process.argv[1]` by the segments `/.bun/install/global/node_modules/@r5n/ariadne/`, `/pnpm/global/`, `/yarn/global/` and `/lib/node_modules/@r5n/ariadne/` to bun, pnpm, yarn or npm, in that order.
  - `updateArgv(method, version)` returns `bun add -g`, `pnpm add -g`, `yarn global add` or `npm install -g` with `@r5n/ariadne@<version>`.
  - `installCommand(method)` returns the same without a version, with bun for an unknown method.
- `check.ts` `checkNow(env)` is the foreground fetch of `ari update`. It records the answer or the failure in the cache, and does nothing when `ARI_UPDATE_CHECK=0`.

**Command `ari update`** (`commands/update.ts`, tier `advanced`, `json: true`, placed after doctor):

- **No flags.** It runs `checkNow` and prints the document:

  ```
  { current, latest, updateAvailable, checkedAt, method, command, reason, notify, applied, userInstall }
  ```

  - It exits 0 also when the registry cannot be reached, with `latest: null` and a `reason`.
  - Agents may run it.
  - The child of the refresh is this same command. With `ARI_UPDATE_LOCK` set, it releases the lock after it writes the cache.
- **`--notify on|off`** sets `updates` in `~/.ari/cli-state.json` through `ctx.config`. `AriadneState` widens to `{ updates?: "on" | "off" }`. It cannot be combined with `--apply` or `--dry-run` (a usage error).
- **`--apply`:**
  1. Refuses inside `ARI_RUN` (`UpdateInsideRun`).
  2. Refuses unless stdin and stdout are terminals and JSON mode is off (`UpdateNeedsTerminal`).
  3. Detects the method. An unknown one fails with `UpdateMethodUnknown`, naming the path and the bun and npm commands.
  4. Checks the registry. When the newest release is not newer than the running version, it reports "up to date" and stops. When the registry is unknown, it installs the `latest` tag, or `next` for a pre-release.
  5. Runs the manager, found with `Bun.which`, with inherited stdio, and checks `exitCode`. A failure is `UpdateFailed`, naming the command and the exit code. A manager that is not on `PATH` is `UpdateFailed` too, naming the command and saying that the program is not on `PATH`.
     - **Working directory.** The manager, the version probe and the continuation all run with the home directory (`userHome`) as their working directory, never the repository the person stands in. Package managers read launcher files from their working directory (`.npmrc`, `.yarnrc`, `.yarnrc.yml` with `yarnPath`, `bunfig.toml`, a `package.json` `packageManager`), as `docs/reference.md` records for review copies. A cloned repository could otherwise redirect the update to its own registry or its own program, and in a Yarn Berry repository `yarn global add` would reach a Yarn without `global`. A test pins it: the manager shim and the recorder `ari` record their working directory, which must be the fixture home while ari runs in the repository.
  6. When `~/.ari/user-install.json` exists, it continues with the newly installed ari:
     - It does not reuse `process.argv[1]`. pnpm keeps each version in its own store directory, and an npm of another prefix installs elsewhere, so the running entry can still be the old version after the manager succeeded.
     - Instead it resolves `ari` on `PATH` again (`Bun.which`), which is also the ari that the user hooks start (`command -v ari`). It asks that binary for its version with `detectBinary` (`agents/detect.ts`, the probe that doctor uses).
     - It fails with `UpdateNotOnPath` in any of these cases: no `ari` is on `PATH`; the `PATH` binary reports no version (the probe timed out or failed); or the expected version is known and the `PATH` binary reports another one. The message names the path and the versions, and says to run the user-scope install with the new ari. Nothing more is started.
     - Otherwise it runs `<that ari> install --scope user` with inherited stdio, so the new binary previews its changes and asks in the same terminal. It never passes `--yes`.
     - A non-zero exit is `UpdateUserInstallFailed`, naming the exit code and the command to run again.
- **`--dry-run`**, with or without `--apply`, needs no terminal. It prints the manager command (and the continuation when the manifest exists), runs nothing, and fails like `--apply` when the method is unknown.

**Wiring:**

- **Session start.** `sessionStartText` adds an update part after the import lines:
  - it calls `refreshWhenStale`;
  - when `updateNotice` holds, it adds one line: `Setup: Ariadne <latest> is available (this is <current>); ask the person to run 'ari update --apply'`;
  - an error only adds a warning;
  - nothing happens inside `ARI_RUN` or with the check off.
- **Suggest.** `suggestions` appends one row, `ari update --apply` with the reason `Ariadne <latest> is available (this is <current>)`, after the project rows. It is cache-only, never refreshes, and is subject to the three-row limit.
- **Doctor.**
  - `doctor/update.ts` adds an `ari update` check after `git on PATH`, only while the check is on and the cache holds a valid `latest`:
    - `ok` for no newer release;
    - `warn` with the hint `ari update --apply` for a newer one.
  - The `ari on PATH` hint uses `installCommand(detected)`.
  - **Deviation from the design file:** doctor never starts the refresh, because its documented contract is that it writes nothing. It shows the cached state, and session start or `ari update` refreshes it.
- **Install hint.** `INSTALL_HINT` uses `installCommand(detected)`, which is unchanged for a checkout.

**Tests:**

- `tests/helpers/fake-registry.ts` is a `Bun.serve` on 127.0.0.1, port 0. It records the method, path and `User-Agent` of each request, and serves a configurable body or status, optionally holding the answer until the test releases it.
- `tests/helpers/update.ts` has:
  - the update environment (`ARI_UPDATE_CHECK=1`, `CI`, `NO_UPDATE_NOTIFIER` and `npm_config_registry` emptied, `ARI_UPDATE_REGISTRY` set to the fake);
  - cache fixtures with chosen timestamps;
  - fixture entries under fake global stores. Each entry sets `isTTY` when asked and then imports `src/cli.ts`, so `process.argv[1]` is the fixture path.
- A manager shim on the subprocess `PATH` records its argv. It installs a new `ari` recorder into a directory on that `PATH`, which answers `--version` with the installed version and records every other argv. The "new binary" is then provably the one started, and a recorder that reports the old version proves the `UpdateNotOnPath` refusal. A pnpm fixture whose entry lives in a versioned store directory (`pnpm/global/5/.pnpm/@r5n+ariadne@<old>/...`) shows that the continuation never reuses the running entry.
- `update-version.test.ts` covers the pure version selection.
- `source-guards.test.ts` scans `src` for `fetch(` and for imports of `update/registry` and `update/check`.

## Acceptance criteria

- AC-1: 'ari update --json' against a Bun.serve fake on 127.0.0.1 named by ARI_UPDATE_REGISTRY exits 0 and prints current, latest, updateAvailable, checkedAt, method, command, reason and notify with the fake's latest version. The fake sees one GET of /-/package/@r5n%2fariadne/dist-tags with User-Agent ari-update-check, and ~/.ari/update.json then holds the answer. Version selection ignores pre-release tags for a stable running version and takes the newer of latest and next for a pre-release one (pinned in update-version.test.ts).
- AC-2: Each of these makes 'ari update --json' exit 0 with latest null, updateAvailable false and a reason, and records the failure in ~/.ari/update.json: a closed port, an HTTP error status, a body over 64 KiB, a body that is not JSON, and a latest tag that is not semver. With that cache, session start, bare 'ari --help --json' and 'ari doctor --json' show no update line, suggestion or check.
- AC-3: Session start in a governed repository, with the check enabled and a missing or stale cache, starts one detached 'ari update --json' refresh and exits while the fake registry still holds its answer. Two concurrent session starts lead to exactly one request. No refresh starts when the last attempt succeeded less than 24 h ago or failed less than 6 h ago; one starts when it succeeded 25 h ago or failed 7 h ago.
- AC-4: Each of ARI_UPDATE_CHECK=0, NO_UPDATE_NOTIFIER, CI, ARI_RUN and 'ari update --notify off' leaves a session start with a missing cache without a refresh: no update.json, no update.lock and zero requests. `--notify off` is stored as updates in ~/.ari/cli-state.json, and --notify on undoes it. ARI_UPDATE_CHECK=0 also makes 'ari update' send no request and report the reason.
- AC-5: With a cached newer version:
  - session start in a governed repository adds the line "Setup: Ariadne <latest> is available (this is <current>); ask the person to run 'ari update --apply'";
  - 'ari --help --json' lists the suggestion 'ari update --apply';
  - 'ari doctor --json' has an 'ari update' warn check with that hint.

  With the running version cached, doctor passes that check and the others say nothing. A repository without .ari gets no session line. Bare ari and doctor send no request and start no refresh.
- AC-6: A static test fails in either case:
  - fetch( appears in packages/ariadne/src outside services/update/registry.ts;
  - a module outside services/update/ and commands/update.ts imports the registry or the foreground check.
- AC-7: Install method detection, run at the CLI boundary from fixture entries, maps each path to its command of @r5n/ariadne@<version>, which 'ari update --json' reports as method and command:
  - a bun path (.bun/install/global/node_modules/@r5n/ariadne/) to 'bun add -g';
  - an npm path (lib/node_modules/@r5n/ariadne/) to 'npm install -g';
  - a pnpm path (pnpm/global/) to 'pnpm add -g';
  - a yarn path (yarn/global/) to 'yarn global add'.

  A source checkout reports method null and command null.
- AC-8: 'ari update --apply' fails before any request or process start:
  - with _tag UpdateInsideRun inside ARI_RUN;
  - with _tag UpdateNeedsTerminal without a terminal, or with --json.

  In a terminal from a source checkout it fails with _tag UpdateMethodUnknown, naming the path and the bun and npm commands. 'ari update --dry-run' works without a terminal, prints the manager command and runs nothing.
- AC-9: With a manager shim passed through the subprocess PATH, 'ari update --apply' in a terminal runs the manager once with the expected argv.
  - A non-zero exit fails with _tag UpdateFailed, naming the command and the exit code.
  - When ~/.ari/user-install.json exists, it then starts the newly installed entry (which the shim rewrote) with 'install --scope user' and no --yes. Without that manifest it starts nothing more.
  - When the registry's version equals the running one, it reports up to date and runs no manager.
- AC-10: The 'ari install' self-check hint and the doctor 'ari on PATH' hint name the detected manager's install command. They keep 'bun add -g @r5n/ariadne' for an unknown method, so the existing install and doctor tests pass unchanged.
- AC-11: 'ari --help --json' lists update as an advanced JSON command right after doctor. The help, command-drift, session-start, user-scope, suggestions, doctor and install tests pass. README.md, docs/reference.md, docs/design.md and the package AGENTS.md describe the command, the cache, the switches and the notices.

## Scope

**Changed:**

- New source:
  - `src/services/update/` (`registry.ts`, `cache.ts`, `version.ts`, `enabled.ts`, `refresh.ts`, `notice.ts`, `installer.ts`, `check.ts`);
  - `src/commands/update.ts` and `src/commands/update-render.ts`.
- New tests:
  - `tests/cli/update.test.ts`, `tests/cli/update-refresh.test.ts`, `tests/cli/update-apply.test.ts`;
  - `tests/cli/source-guards.test.ts` and `tests/services/update-version.test.ts`;
  - `tests/helpers/fake-registry.ts` and `tests/helpers/update.ts`.
- Small additions:
  - `src/commands/index.ts` and `src/cli.ts`: the command;
  - `src/define-command.ts`: the `updates` key;
  - `src/services/hooks/session-start.ts`: one part;
  - `src/services/suggest.ts`: one row;
  - `src/services/doctor/run.ts` and the new `doctor/update.ts`: one check;
  - `src/services/doctor/executable.ts` and `src/services/install/self-check.ts`: the detected install command;
  - `tests/cli/help.test.ts`: the new command in the tier list and the count 18.
- Docs: `README.md`, `docs/reference.md`, `docs/design.md` and the package `AGENTS.md`.

**Left alone:**

- `test-setup.ts`, `tests/helpers/cli.ts` and the pinned doctor, suggestions, session-start, user-scope, install and command-drift tests are locked.
- The user-scope install, uninstall and setup check belong to the parallel lane. They remove `update.json`, `update.lock` and the `updates` key at user uninstall, and fold the session line into the setup check.
- The shell deny list for `ari update --apply` is the later people-only task. Until then the terminal guard keeps an agent without a terminal out.
- `SECURITY.md` says under "What leaves the machine" that Ariadne opens no network connection of its own, which this change makes false. The file is outside this task's frozen scope, and a frozen contract changes only with a person. A follow-up task on this branch, created as soon as this one is done and committed before the branch merges, rewrites that sentence: the dist-tags request (host, path, `User-Agent`, no credentials), when it runs (a detached refresh at most once a day from session start in a governed repository, and `ari update` on request), and the switches that turn it off. Until then `docs/reference.md` and `README.md` document the request.

## Risks and open questions

- **A detached child that dies** leaves `update.lock` for up to 60 s. Its stamp already records the failure "the refresh did not finish", so the next attempt comes 6 h later, as after any failure. The stamp keeps the last known `latest`, `next` and `checkedAt`, so a notice from an earlier success survives a failed refresh, while `ari update` reports the result of its own attempt.
- **Bun's `fetch` sends its own default headers** (`Accept`, `Host`, `Connection`) beside our `User-Agent`. The tests pin our `User-Agent` and the path. No credentials or tokens are ever sent, because the request carries no `.npmrc` data.
- **Detection relies on path segments.** A custom prefix (for example `npm config set prefix ~/.npm-global`) still ends in `lib/node_modules`. A Volta or asdf shim resolves through `realpath`. Anything else reports `UpdateMethodUnknown` with both common commands, so the person is never stuck.
- **The continuation** calls `install --scope user`, which exists only after the parallel lane merges. Until then the manifest never exists, so the continuation never runs. The test proves the hand-off with a recorder `ari`, not the real install.
- **The version probe.** `ari --version` of the `PATH` binary is a process start with a 5 s limit (`detectBinary`). With an unknown expected version (the registry could not be reached), any version is accepted, because the person explicitly asked to update to the latest tag.
- **SECURITY.md** stays wrong until the follow-up task lands on this branch (see Scope).
- **Review agents' sessions.** `services/review/run.ts` starts review agents through `agentEnvironment`, whose default `minimalEnvironment` drops `ARI_UPDATE_CHECK`, `NO_UPDATE_NOTIFIER`, `CI` and `ARI_RUN`. Once user-scope hooks exist, a review copy that holds `.ari/` could start a refresh and show the update line to a reviewer, even when the person set `ARI_UPDATE_CHECK=0` or the review runs inside `ari run`. Only `--notify off` (a file in the home) still holds there. `agent-process.ts` is outside this task's scope. The follow-up task that fixes SECURITY.md also adds the three switches to the variables that `minimalEnvironment` keeps, and makes `ari review` and the review gate mark their agents (for example through the existing unattended marker), so the update check stays quiet in review sessions.
- **Doctor** shows a cache that can be up to a day old, by decision. It never starts a process or writes, because it promises to write nothing.
