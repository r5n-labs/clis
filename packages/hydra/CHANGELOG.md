# @r5n/hydra

## ✨ 0.13.0 (2026-11-29)

### 🪨 Features

- [`ca3c322`](https://github.com/r5n-labs/clis/commit/ca3c322) feat(hydra): resolve state from one fixed home
  <details>
  <summary>Details</summary>

  Hydra kept its config, shared runner binaries and runner directories in
  .hydra of the working directory, so running it from two directories made
  two independent fleets that could not see each other. State now lives in
  one home resolved before the config is loaded: --home <path> anywhere on
  the command line, then HYDRA_HOME, then ~/.hydra. Relative paths are
  refused instead of being resolved against the working directory. hydra
  init creates the home with mode 0700 and writes absolute runner
  directories.
  
  Every command now loads the config strictly. A file that cannot be read
  or parsed, or a profile or runner record without its identifying fields,
  stops the command with exit code 1 and names the problem, rather than
  falling back to an empty config that a later save could build on.
  ConfigManager gains opt-in strict and parse options for this; other
  CLIs keep the lenient behaviour.
  
  Fleets created by 0.12 or earlier keep working when HYDRA_HOME or --home
  points at their .hydra directory: relative directories they recorded
  resolve against the directory that holds the home, where those versions
  ran. Commands warn when the working directory holds a .hydra home that
  is not in use, and hydra doctor prints the home in use and every other
  home it finds in the working directory, its parents and the default
  location, with their profile and runner counts.
  </details>

### 🪨 Bug fixes

- [`91b8c20`](https://github.com/r5n-labs/clis/commit/91b8c20) fix(hydra): refuse to guess the fleet when the working directory holds a home
  <details>
  <summary>Details</summary>

  With no --home and no HYDRA_HOME, a command run in the directory of a
  0.12 fleet acted on the default ~/.hydra fleet after one warning, so a
  command line that used to mean the old fleet could stop, deregister or
  delete the runners of another one. resolveHome now reports whether the
  home came from the flag, the environment or the default. When it is the
  default and the working directory holds a different home, commands that
  change runners or the config, and interactive mode, stop and name both
  homes; status, logs and profile list keep the warning, and doctor lists
  the home. With an explicit home the warning stays visible in interactive
  mode instead of being cleared by the intro.
  
  A damaged config.json no longer blocks --help, --version or doctor. A
  strict ConfigManager now records the load failure and refuses every
  read and write instead of throwing from its constructor, so Hydra can
  check it before any other command runs, and doctor prints the homes it
  finds before it reports the failure. The failure is an Exit with a hint
  to repair the file or select another home.
  
  A relative profile or runner directory resolves against the directory
  that holds the home only for homes named .hydra, the 0.12 layout; in any
  other home it resolves against the home, so it stays inside it. The
  schema now requires the profile fields the loader requires and no longer
  advertises defaults the loader does not apply.
  
  CLI tests point HOME at a fixture so doctor never reads the developer's
  own home, and new tests cover the refusal, an explicit home, a removal
  in a 0.12 home from another directory and an unreadable config.
  </details>

### 🪨 Features

- [`7e20b00`](https://github.com/r5n-labs/clis/commit/7e20b00) feat(hydra): call the GitHub API with App or gh credentials
  <details>
  <summary>Details</summary>

  Hydra reached GitHub only through gh api subprocesses and handed the
  registration and removal tokens to config.sh as --token, where other
  users on the host could read them with ps while config.sh ran. It could
  also act only as the operator's gh login, which a long-running service
  should not depend on.
  
  A small fetch-based client now makes Hydra's GitHub calls. It follows
  next-page links only beneath the API root, retries server errors and
  network failures on requests that are safe to repeat, waits out short
  rate limits and stops with the reset time on long ones, and does not
  follow redirects. Its errors carry the operation, method, path, status
  and GitHub's message with any token removed, and never echo a response
  body.
  
  The optional credentials section selects how it authenticates. The gh
  mode, the default, reads gh auth token once into memory. The app mode
  reads a GitHub App's private key only when it needs a token and refuses
  a key file that the current user does not own or that its group or
  others can open. It signs an RS256 JWT with node:crypto and exchanges it
  for an installation token, kept in memory until five minutes before it
  expires. Strict load validates the section and refuses unknown keys in
  it.
  
  config.sh now gets the token in ACTIONS_RUNNER_INPUT_TOKEN, which the
  runner reads and removes from its environment, so the token is on no
  command line. The latest runner tag must be a plain version before
  Hydra uses it in paths and URLs. hydra doctor names the credentials in
  use and checks the key file's owner and mode without reading it.
  HYDRA_GITHUB_API_URL replaces the API root, for example with a proxy;
  plain http is accepted only on a loopback address.
  </details>

### 🪨 Bug fixes

- [`2456251`](https://github.com/r5n-labs/clis/commit/2456251) fix(hydra): classify requests the way the command router does
  <details>
  <summary>Details</summary>

  The home guard treated two command lines as help requests although
  cli-core runs the command: a help flag before a command that has
  arguments, such as hydra --help remove default, and a command after a
  leading --, such as hydra -- stop default. Both skipped the refusal and
  the strict config check, so from the directory of a 0.12 fleet they
  could stop, deregister and delete the runners of the default fleet.
  
  requestKind now takes the command as the argument parser does,
  including the first token after --, and reports help only when the
  router prints it: no command and only help or version flags, the help
  command, a help flag with nothing but options after the command, or a
  help flag among the command's own arguments before --. Every other
  command line is a read or a write and goes through the guard.
  
  Unit tests pin the classification of each shape, and the refusal table
  covers both command lines from the CLI.
  </details>
- [`11fea0b`](https://github.com/r5n-labs/clis/commit/11fea0b) fix(hydra): check numberOfMachines when the config loads
  <details>
  <summary>Details</summary>

  The reference promised that a known field with the wrong type stops the
  command, but the loader never checked numberOfMachines. A profile with
  "numberOfMachines": "two" loaded, profile list printed "0/two created"
  and create failed later with a runner-count error that did not name the
  field. The loader now applies the runner-count schema to the field, so
  a command that reads the config stops on such a profile and names
  profiles.<name>.numberOfMachines. The reference also says that job hook
  settings are checked when a command installs or reports the hooks.
  </details>

### 🪨 Features

- [`8e61fb1`](https://github.com/r5n-labs/clis/commit/8e61fb1) feat(hydra): list, compare and delete runners by id
  <details>
  <summary>Details</summary>

  Hydra only ever looked at its own directories, so a registration that
  GitHub still listed after its runner directory was deleted, or after a
  home was lost, stayed behind as an offline runner that no Hydra command
  could see or remove.
  
  A runners module now lists an organisation's or a repository's runners
  through the GitHub client, following every page, reads one runner by id
  and deletes one by id, treating a 404 as already gone and a 422 as busy.
  
  hydra status --github compares those registrations with the runners in
  the home, per organisation or repository. It matches a runner by the id
  in its .runner file, or by name when the file records none, and counts
  runner directories that config.json does not record. Each runner is
  shown as in both places, only in this home or only on GitHub, with
  GitHub's online, offline and busy state.
  
  hydra reconcile deletes a registration only on positive evidence: it is
  only on GitHub, offline and idle, named <name>-<n> for a profile of the
  same organisation or repository, and recorded neither under another
  name in this home nor in any other Hydra home that doctor would find.
  Everything else is reported and left alone. --dry-run prints what it
  would delete. Otherwise it asks on a terminal or needs --yes, reads
  each registration again right before deleting it and keeps it if it
  has changed. An API error while listing, or another home it cannot
  read, stops it before it deletes anything.
  </details>

### 🪨 Features

- [`0b9c9e2`](https://github.com/r5n-labs/clis/commit/0b9c9e2) feat(hydra): drain and deregister 0.x fleets safely
  <details>
  <summary>Details</summary>

  A 0.x fleet could only be retired with hydra remove, which stops each
  runner straight away and so kills any job it is running. It also
  assumes every runner still has Hydra's shared layout, and cannot tell
  whether a directory really belongs to the home.
  
  hydra legacy splits the retirement into steps, each of which checks the
  one before it:
  
  - inventory lists every recorded runner and every directory in a
    profile's directory, with its process, GitHub's online and busy state,
    whether it is drained, and its binaries: the shared layout, or a
    runner that updated itself into versioned bin and externals copies.
  - drain moves the runners into a runner group that no repository may
    use, creating it with selected visibility and no repositories, so
    GitHub assigns them no new jobs. It refuses a group that is the
    default, allows public repositories or gives any repository access.
  - stop stops a drained runner only when GitHub reports it idle and no
    Runner.Worker runs from its directory, reading both again right
    before it signals that runner's process group. --wait keeps checking
    busy runners until their jobs finish; it never sends SIGKILL.
  - deregister deletes the registrations of stopped runners by id, after
    reading each again.
  - wipe deletes the directories and records of runners that are stopped
    and that GitHub answers with a 404 for, removing only the entries a
    0.x runner creates. Any other entry stops the wipe before it deletes
    anything.
  
  Hydra acts only on runners it can prove are the home's: recorded in
  config.json, in their profile's directory, with a .runner file that
  names the recorded runner and the profile's organisation or repository,
  and listed by GitHub under that id and name. A process counts as the
  runner's only when the pid in its .pid file leads the process group of
  every listener and worker running from its directory. Everything else
  is listed with the reason and left alone. Every step that changes
  something takes --dry-run, and asks on a terminal or needs --yes.
  </details>

### 🪨 Bug fixes

- [`318abe3`](https://github.com/r5n-labs/clis/commit/318abe3) fix(hydra): take the request kind from cli-core's own argument parser
  <details>
  <summary>Details</summary>

  Splitting the command line by hand still differed from mri in corner
  cases: a boolean flag takes a following "true" or "false" as its value,
  so hydra -i -h true has no command and opens interactive mode, while
  the hand-written split saw the command "true" with a help flag and
  skipped the home guard.
  
  cli-core now exports its global argument definitions and
  parseGlobalArgs, and requestKind parses the command line with them and
  the --home definition, so the command, the flags and the arguments after
  the command are exactly what AbstractCLI routes. Help is still decided
  the way AbstractCLI and the router decide it: version or no interactive
  flag without a command, the help command, a help flag with no argument
  after the command, or a help flag among the command's arguments before
  --. A command line that fails to parse is treated as a write; unless the
  guard refuses it, cli-core then reports the parse error.
  </details>

### 🪨 Bug fixes

- [`166e085`](https://github.com/r5n-labs/clis/commit/166e085) fix(hydra): share one GitHub connection and mint removal tokens first
  <details>
  <summary>Details</summary>

  Each provider opened its own GitHub connection, so a command that
  touched several profiles asked gh for its token, or minted an
  installation token, once per profile. Every provider of a command now
  shares one connection.
  
  The API root was checked when a provider was built, so a malformed
  HYDRA_GITHUB_API_URL stopped status, stop, logs and doctor although they
  never call GitHub. It is now checked on the first request, and doctor
  prints the root in use, or why Hydra refuses it, beside the credentials.
  Plain http is accepted only for 127.0.0.1 and [::1], no longer for the
  name localhost.
  
  hydra remove and hydra profile remove stopped a runner before minting
  the token that deregisters it, so a credentials or permission failure
  left the runner stopped mid-job and still registered. The provider now
  mints the token first and stops the runner only once it has one.
  
  A failed installation-token mint now surfaces as a credentials error
  with the App hint instead of the permission hint of the call that needed
  the token. Empty registration, removal and installation tokens are
  refused. An exhausted rate limit without a reset time stops at once
  instead of being retried without a pause, and a failure while reading a
  response body names the operation and the path.
  
  Tests no longer reach api.github.com: the CLI helpers default the API
  root to a closed loopback port and the 0.x removal test uses a fake API.
  Key files get their mode from chmod, so the umask cannot change it. New
  tests cover redirects, dropped connections, a missing reset time, the
  shared connection, the removal order and doctor's API root line.
  </details>

### 🪨 Bug fixes

- [`950d1df`](https://github.com/r5n-labs/clis/commit/950d1df) fix(hydra): delete a registration only on this home's own record
  <details>
  <summary>Details</summary>

  hydra reconcile took a registration named <name>-<n> as this home's
  whenever nothing in the home matched it, so it could delete the runner
  of another host or home that uses the same runner name, and the runner
  that hydra create was registering at that moment, whose directory had
  no .runner file yet. A runner whose directory had been deleted by hand
  kept its config.json entry, was matched by name and never reconciled.
  
  A registration is now deleted only when config.json records the runner,
  its directory is gone or holds no .runner file, and the registration
  has the GitHub id the record holds, or its name when the record holds
  none. hydra create records that id. Every runner directory counts as a
  runner of this home, with or without a .runner file, and a registration
  that nothing in the home records is reported and left alone. Right
  before each delete Hydra checks that the directory still holds no
  .runner file.
  
  status --github shows a recorded runner without a runner directory as
  such, together with its registration. While another home's config.json
  cannot be read, status --github marks nothing stale and names the home,
  and reconcile --dry-run refuses as the real run does. A registration
  that GitHub lists under another name by the time of the delete gets its
  own outcome text. New tests cover these cases, a registration that
  started a job between the list and the delete, and a renamed one.
  </details>

### 🪨 Bug fixes

- [`99e598f`](https://github.com/r5n-labs/clis/commit/99e598f) fix(hydra): harden the legacy ownership checks and resume a failed wipe
  <details>
  <summary>Details</summary>

  A runner directory recorded as <profile directory>/.. passed the check
  that it sits directly inside its profile's directory, because the check
  ran on the path before it was normalised. Hydra now normalises the
  recorded directory first and uses that path for every later step.
  
  A wipe that failed part way could not run again. Entries were deleted
  in readdir order, so .runner could go first, and the record then stayed
  behind for a runner that every later run refused. Wipe now deletes
  .runner only after everything else, then the empty directory, and
  reports a failure with the runner, its directory and what to do next.
  It drops a record whose directory is already gone once the runner is
  stopped and GitHub lists nothing under its recorded id or name.
  
  A .pid file naming a live process while no runner runs from the
  directory, as after a restart that reused the pid, made the runner
  unproven for good, and every step sent the operator back to hydra
  legacy stop. It is now reported as a stale .pid with a hint to check
  the process and delete the file, and no step signals it. Processes
  Hydra cannot prove get a hint to stop them by hand instead.
  
  The error hint of hydra legacy deregister named hydra reconcile; it
  now names legacy deregister. The reference says GitHub must list a
  runner under the recorded name only while it lists its id, as wipe
  expects, and the byte order mark regex uses an escape.
  
  New tests cover a .pid naming another process, a listener outside the
  recorded process group, a stale .pid, drain groups that are the
  default, visible to all repositories or open to public repositories, a
  .runner file naming another organisation, a symbolic link, a directory
  outside its profile, a runner renamed or taken out of the drain group
  before stop signals it, and a wipe that fails part way.
  </details>

## ✨ 0.12.0 (2026-10-31)

### 🪨 Features

- [`19a39f8`](https://github.com/r5n-labs/clis/commit/19a39f8) feat(hydra): add doctor command for DNS and job hooks
  <details>
  <summary>Details</summary>

  Rolling the job hooks out across a fleet needs a quick way to see whether
  DNS works on the host and whether every runner has loaded the hooks.
  hydra doctor prints the DNS servers in use, times a lookup of each
  DNS-wait host with the command the hook uses, and lists each runner's
  hooks as configured, missing, outdated, off or set to another script. It
  marks running runners whose .env changed after they started, because the
  runner reads .env only at startup.
  
  Runner status now carries the start time from the pid file so doctor can
  make that comparison.
  </details>
- [`70e3277`](https://github.com/r5n-labs/clis/commit/70e3277) feat(hydra): clean the job workspace after every job
  <details>
  <summary>Details</summary>

  Runners are reused between jobs and only stopped runners had their _work
  directory cleared, so every job inherited the previous job's checkouts and
  temporary files. Install a job-completed hook that removes the finished
  job's pipeline directory and the contents of _temp, and keeps the runner's
  own state and, unless keepToolCache is off, the tool cache.
  
  The script acts only on paths that resolve physically inside its own
  runner's _work directory. It refuses unset, relative and runner-owned
  workspaces, symlinks that leave _work, other runners' directories and a
  symlinked _work or _temp, and it leaves the file-command files the runner
  still reads after the hook. It always exits 0 and reports what it could
  not remove as warnings, so a cleanup problem never fails a finished job.
  
  New profiles get the hook from hydra init; profiles without the setting
  keep it off until enabled, so upgrading does not start deleting existing
  workspaces. The reference documents the residual risk of runners that
  share one user without VM isolation.
  </details>
- [`b4b52cc`](https://github.com/r5n-labs/clis/commit/b4b52cc) feat(hydra): wait for DNS before every job
  <details>
  <summary>Details</summary>

  The runner host's resolver refused new lookups for over a minute at a
  time, and jobs that started during an outage failed at checkout. Install a
  job-started hook that waits for the GitHub hosts to resolve, warns how
  long it waited, and fails the job only when DNS has not recovered within
  the timeout.
  
  The hook script lives in each runner's hydra-hooks directory and the
  runner's .env points at it. hydra create writes both after registration
  and hydra update rewrites them on every runner, including runners already
  on the latest version, so existing fleets pick the hook up. The .env merge
  replaces lines in place, keeps every other line, and removes only Hydra's
  own line when the hook is disabled. A disabled hook becomes a no-op
  script rather than disappearing, because a runner still running with the
  old .env would otherwise fail every job. Update reports the restart a
  running runner needs instead of interrupting its job.
  
  Profiles gain a validated jobHooks.dns section (enabled, hosts,
  timeoutSeconds); hydra init writes the defaults and profiles without the
  section use them.
  </details>

## 🐛 0.11.3 (2026-10-05)

### 🪨 Refactoring

- [`a686948`](https://github.com/r5n-labs/clis/commit/a686948) refactor(hydra): drop unused provider barrel re-exports
  <details>
  <summary>Details</summary>

  Remove barrel entries that nothing imports through the barrel and stop
  exporting two constants used only inside cleanup.
  </details>
- [`952d555`](https://github.com/r5n-labs/clis/commit/952d555) refactor(hydra): test log cleanup through its boundaries
  <details>
  <summary>Details</summary>

  Remove exports and barrel entries that only tests used, cover log
  classification through discoverLogFiles, and replace the cutoff formula test
  with a performCleanup case proving that olderThanDays counts whole days.
  </details>

### 🪨 Tests

- [`57654d4`](https://github.com/r5n-labs/clis/commit/57654d4) test(hydra): fold cleanup option checks into the mutating options table
  <details>
  <summary>Details</summary>

  Every row now asserts its exit code and output and that a _work marker
  survives, including the dry-run cleanup that previously had its own file.
  </details>

### Dependency updates
- `@r5n/tools` 0.3.0 → 0.3.1

## 🐛 0.11.2 (2026-10-04)

### 🪨 Publish the redesigned logos

<details>
<summary>Description</summary>

  The previous patch was tagged in git but never reached npm because trusted publishing was not yet configured for Argus and Atlas.
</details>

## 🐛 0.11.1 (2026-10-04)

### 🪨 Documentation

- [`cee4b11`](https://github.com/r5n-labs/clis/commit/cee4b11) docs: redesign CLI logos as geometric marks
  <details>
  <summary>Details</summary>

  Replace the uneven silhouettes with one family of bold, minimal marks that
  share a palette and a single terracotta accent, so every logo stays legible
  at README and favicon sizes. Drop the unused Sisyphus PNG because only the
  SVG logos are referenced.
  </details>

## ✨ 0.11.0 (2026-10-03)

### 🪨 Features

- [`6559a38`](https://github.com/r5n-labs/clis/commit/6559a38) feat(argus): support Cloudflare models and refresh CLI guides (#44)
  <details>
  <summary>Details</summary>

  Allow Argus to use Cloudflare Clef and Clef Flash through a shared evaluator, with provider-aware limits, canonical model identities and saved-response recovery.
  
  Make the CLI entry points easier to read with concise READMEs, linked reference guides and recognisable mythological logos for Sisyphus, Hydra, Atlas and Argus.
  
  Install the repository-local test-audit skill, repair recovery coverage to exercise real interrupted runs and remove a duplicate validation case.
  </details>

## ✨ 0.10.0 (2026-10-03)

### 🪨 Features

- [`991f08b`](https://github.com/r5n-labs/clis/commit/991f08b) feat(argus): add incremental reviews and harden CLI workflows (#43)
  <details>
  <summary>Details</summary>

  Add the private Argus CLI for incremental reviews of TypeScript, TSX,
  GDScript, Godot resources and gettext. Persist source evidence, evaluations,
  review snapshots and verdicts so cached results remain tied to the code
  under review. Bundle the parsers and portable HTML report in one executable.
  
  Preserve configuration and runner data across the shared CLIs. Harden
  Sisyphus commit analysis, previews, provider file discovery, publication
  manifests and ledger archival to prevent incomplete release plans and
  loss of existing state.
  
  Share npm output parsing and JSON update logic, and replace private-helper
  test seams with checks at command, child-process and publication boundaries.
  
  Validation: 1,698 tests pass with one conditional skip; all six CI checks,
  workspace type checks, lint, builds and copied-executable smoke checks pass.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.4.4 → 0.5.0
- `@r5n/sisyphus` 0.10.0 → 0.11.0

## 🐛 0.9.4 (2026-09-16)

### 🪨 Bug fixes

- [`a34aee1`](https://github.com/r5n-labs/clis/commit/a34aee1) fix(hydra): preserve runner state across lifecycle failures
  <details>
  <summary>Details</summary>

  Track completed registrations and removals as they happen so partial failures remain recoverable. Publish only complete downloads, stop the selected detached process group, update each stale runner and reject unknown options before mutation. Keep runner binaries under explicit Hydra update control.
  </details>
- [`5092729`](https://github.com/r5n-labs/clis/commit/5092729) fix(sisyphus): close the gauntlet findings across planning, previews and reporting
  <details>
  <summary>Details</summary>

  Graduation is now decided per package, not per stone. applyStone seeds
  the graduating set from explicitly bumped packages that are leaving a
  prerelease and closes it transitively over workspace dependencies, so
  merging an unrelated graduating stone can no longer promote an
  independent mid-prerelease dependent to a stable version. An untagged
  dependency bump on a non-canonical prerelease now fails closed instead
  of silently graduating.
  
  breakCycle trims the stuck subgraph to genuine cycle members before
  choosing what to force, so an acyclic package behind a cycle is no
  longer published before its own dependency or reported as cyclic.
  
  roll strips config.ignore before merging stones, so an ignored-only
  stone can neither trigger the tag-homogeneity error nor brick release CI;
  an empty release distinguishes ignored-only (graceful skip) from stale
  stones referencing unknown packages (hard error naming them). The same
  distinction now guards release-pr via shared release-plan helpers, and
  its PR title is capped instead of unbounded.
  
  check and the version previews predict versions through applyStone, so
  what the user is shown matches what roll will produce, and one invalid
  manifest degrades a single row instead of killing the command. pr now
  rejects explicitly requested ignored packages, and migrate validates
  every changeset before writing any stone.
  
  roll --json no longer treats the flag as consent: an interactive
  terminal without --yes fails closed. The report gains a required
  warnings array carrying ignore exclusions, cycle caveats and channel
  problems; per-package git tags are gated on tagsReady like the tag list;
  the stdout guard also intercepts console.log; and a mixed-channel plan
  degrades a dry run to a warning instead of losing the failure report.
  
  Build outputs declared as bare directories now match their contents, a
  missing build executable carries its context label, schema.json accepts
  hidden-directory outputs it previously rejected, hydra's tests are back
  under type-check, and the resume path's root-build skip/re-run behaviour
  is pinned by tests.
  </details>

### Dependency updates
- `@r5n/tools` 0.2.1 → 0.2.2

## 📦 0.9.3 (2026-08-03)

### Dependency updates
- `@r5n/atlas` 0.4.0 → 0.4.1
- `@r5n/cli-core` 0.4.2 → 0.4.3
- `@r5n/sisyphus` 0.9.0 → 0.9.1
- `@r5n/tools` 0.2.0 → 0.2.1

## 🐛 0.9.2 (2026-07-28)

### 🪨 feat: harden profile and release workflows

<details>
<summary>Description</summary>

  Release commits now require a valid commit.email whenever commit.author is set; rolls fail early with 'Invalid release commit author' instead of git's pattern-search fallback. Configs written by older 'sis init' inherit the default email automatically; set both keys, or clear both, to control the release identity.
</details>

## 🐛 0.9.1 (2026-07-20)

### 🪨 Improve CLI help and cleanup safety



## ✨ 0.9.0 (2026-07-20)

### 🪨 Features

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup
- [`9feb9f3`](https://github.com/r5n-labs/clis/commit/9feb9f3) feat(hydra): support organization-level runners

### 🪨 Bug fixes

- [`1d37241`](https://github.com/r5n-labs/clis/commit/1d37241) fix(hydra): drop runtime dependency on private cli-core (published manifest was uninstallable)

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`9079453`](https://github.com/r5n-labs/clis/commit/9079453) chore: restore manifest formatting and sync lockfile after release
- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

## ✨ 0.8.0 (2026-07-20)

### 🪨 Features

- [`9feb9f3`](https://github.com/r5n-labs/clis/commit/9feb9f3) feat(hydra): support organization-level runners

### 🪨 Bug fixes

- [`1d37241`](https://github.com/r5n-labs/clis/commit/1d37241) fix(hydra): drop runtime dependency on private cli-core (published manifest was uninstallable)

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

### 🪨 Features

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup

## ✨ 0.7.0 (2026-07-19)

### 🪨 Features

- [`9feb9f3`](https://github.com/r5n-labs/clis/commit/9feb9f3) feat(hydra): support organization-level runners

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

## ✨ 0.6.0 (2026-07-19)

### 🪨 Features

- [`8a6db08`](https://github.com/r5n-labs/clis/commit/8a6db08) feat(hydra): add logs command for inspecting runner job logs

### 🪨 Bug fixes

- [`1e05c63`](https://github.com/r5n-labs/clis/commit/1e05c63) fix(tools): resolve workspace and catalog protocols on publish with manifest restore

### 🪨 Chores

- [`5ffd491`](https://github.com/r5n-labs/clis/commit/5ffd491) chore: bumps
- [`96ead19`](https://github.com/r5n-labs/clis/commit/96ead19) chore(deps): bump the dependencies group with 5 updates (#19)
  <details>
  <summary>Details</summary>

  Co-authored-by: dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>
  </details>
- [`151af94`](https://github.com/r5n-labs/clis/commit/151af94) chore(deps): bump the dependencies group with 4 updates (#3)
  <details>
  <summary>Details</summary>

  Co-authored-by: dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>
  </details>

### 🪨 Other changes

- [`698f737`](https://github.com/r5n-labs/clis/commit/698f737) [r5n-86] [Hydra] `update` command (#17)
- [`b06781a`](https://github.com/r5n-labs/clis/commit/b06781a) [r5n-64] `hydra` cli (#16)
- [`b1cd013`](https://github.com/r5n-labs/clis/commit/b1cd013) :tada

### Dependency updates
- `@r5n/cli-core` 0.2.0 → 0.2.1
- `@r5n/sisyphus` 0.5.0 → 0.5.1
- `@r5n/tools` 0.0.0 → 0.0.1
