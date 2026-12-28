# @r5n/tools

## ✨ 0.15.0 (2026-12-28)

### 🪨 Features

- [`0caa609`](https://github.com/r5n-labs/clis/commit/0caa609) feat(ariadne): run ari as a native Blood program (#275)
  <details>
  <summary>Details</summary>

  Ariadne becomes a native program written in Blood, like atlas, sisyphus, hydra and argus. It needs neither Bun nor Node to run.
  
  **What stays the same.** All 19 commands, their options, exit codes, `_tag`s and JSON documents, the files in `.ari/` and `~/.ari/`, and the installed hooks. Every deliberate difference is in `ariadne/docs/changes-from-ts.md`. The stories of the tests were recorded from the TypeScript program.
  
  **What is new**
  
  - `ariadne/`: the program, its tests and its documents, with `docs/upgrading.md` for people who come from 0.18.
  - npm: a launcher and one package per platform (macOS arm64, Linux x64 and arm64), as for the other CLIs. Windows, Intel Macs and musl-based Linux stay on 0.18.
  - `clikit`, and with it all five programs: help, failures and lists fit the width of a terminal and use colour there. Output into a file or a pipe is as before.
  
  **CI**
  
  - `Build` packs every npm package and `Integration Tests` installs them and starts their commands.
  - The release binary of ariadne takes a task from its title to `ari done`.
  - Every step now fails when any command of a pipe fails. Four steps that build release binaries ended green after a failure before.
  - `Blood (macos-15)` has 75 minutes, and the binary of ariadne a budget of 8 MiB; Linux x64 needs 6.5 MB and more.
  </details>

### 🪨 Bug fixes

- [`a838283`](https://github.com/r5n-labs/clis/commit/a838283) fix(launchers): refuse an empty program file (#274)
  <details>
  <summary>Details</summary>

  An interrupted installation can leave an empty program file. Some shells run an empty executable as a script that succeeds, so `atlas`, `sis`, `hydra` and `argus` did nothing and ended with 0.
  
  - The four launchers take an empty program file for a missing one: they look further up, and otherwise say that the platform package is not installed, and end with 1.
  - The launcher test has both cases, an empty program alone and an empty one below a whole one, and gives every program that it starts a home of its own.
  
  All four launcher tests and `blood-packaging.test.ts` pass on macOS, with sh and with dash; Linux runs in CI. Each of the three rules was broken on purpose once, and the tests noticed.
  </details>

### 🪨 CI

- [`b73cdf9`](https://github.com/r5n-labs/clis/commit/b73cdf9) ci(ariadne): verify with the base commit's ariadne in either language (#270)
  <details>
  <summary>Details</summary>

  `Ariadne Verify` judges a pull request with the ariadne of its base commit. Once `packages/ariadne` is gone, that commit holds only the Blood source and no built program, so the required check would have nothing to run.
  
  - A base with `packages/ariadne/src/cli.ts` is verified as today, also when `ariadne/` lies beside it.
  - A base with only `ariadne/package.blood` builds that source with the base's own installer and toolchain pin, before anything of the head runs. The build has a home and a cache of its own below `runner.temp`, and refuses any other home.
  - A base with neither, a failed build and an unknown language fail the job.
  
  The base commit's source is now extracted before the head's workspace is set up. The tests of this job move from `workflows.test.ts`, which was close to the limit of 1000 lines, to `ariadne-verify.test.ts`. They run each step in an environment made for it and refuse every place outside their fixture.
  
  Tested locally: the 40 tests of the new file, and 15 deliberately broken rules, each of which failed at least one test. The Blood branch has only run with a stand-in compiler in the tests; no base commit takes it yet.
  </details>

## ✨ 0.14.0 (2026-12-27)

### 🪨 Features

- [`feb40a7`](https://github.com/r5n-labs/clis/commit/feb40a7) feat(argus): review Blood code (#265)
  <details>
  <summary>Details</summary>

  Argus reads Blood sources and has eleven questions about them in the preset
  blood: failures that turn into ordinary values, default arms that swallow a
  variant, traps on outside input, closures that miss the layer of their
  helper, cleanup, error context, ownership in names, repeated work, illegal
  states, effect boundaries and tests that touch the machine.
  
  A configuration without an include reviews .blood files from now on, which
  costs requests. To leave them out, add **/*.blood to exclude. Saved answers
  keep counting, except for .blood files that were already included.
  
  The tables of the grammars are stored sparsely, so the binary grows by less
  than a megabyte.
  </details>

## ✨ 0.13.0 (2026-12-27)

### 🪨 Features

- [`f6d25e6`](https://github.com/r5n-labs/clis/commit/f6d25e6) feat(argus): release the native binary instead of the bundled script (#261)
  <details>
  <summary>Details</summary>

  Argus becomes one native Blood binary per platform and no longer needs Bun.
  @r5n/argus holds a small launcher and installs the binary for macOS arm64,
  Linux x64 or Linux arm64 as an optional dependency. Commands, options, JSON
  documents, exit codes and the files in .argus/ stay as they were.
  
  What changes for people who update:
  
  - There is no binary for Windows, Intel Macs, musl-based Linux such as
    Alpine, or a glibc before 2.36. They stay on @r5n/argus@0.7, which gets no
    further releases.
  - argus run sends its requests with curl, which has to be on PATH.
  - Text output is plain; scripts that read it should use --json.
  - NODE_EXTRA_CA_CERTS and NODE_TLS_REJECT_UNAUTHORIZED have no effect;
    SSL_CERT_FILE and CURL_CA_BUNDLE name the certificates.
  
  argus/docs/upgrading.md has the steps.
  
  In the repository packages/argus is retired. Its guides, changelog, schema
  and logo move to argus/, and a schema that refers to the new one stays at
  the former address, because configs may name it. The release unit continues
  from 0.7.6, the last TypeScript version. bun argus runs the published
  version that the catalog pins, so a review of this repository needs no Blood
  toolchain. CI plans a small review with every release binary, on Linux x64
  with a CPU without AVX, and the size budget follows the measured binaries.
  </details>
- [`491e9aa`](https://github.com/r5n-labs/clis/commit/491e9aa) feat(argus): complete the Blood argus with the planner, runs and reports (#256)
  <details>
  <summary>Details</summary>

  Completes argus in Blood at argus/. It now has every command of
  packages/argus. The npm package is still the TypeScript one; the switch
  comes next.
  
  - The review planner and the runner: argus run with its budgets, retries,
    cache and limits, and report create and report verify.
  - GDScript, Godot projects, scenes and resources, and translations in the
    gettext and Godot formats.
  - Extended groups in glob patterns, such as !(*.test).ts, as Bun.Glob reads
    them.
  - The npm packaging: a launcher and one binary package each for macOS arm64,
    Linux x64 and Linux arm64, with the licences of the parsers and of the
    Blood library.
  - The character classes of the parsers come from fixed tables, so letters
    outside ASCII are read the same on every system. tree-sitter is at 0.27.3.
  
  Most tests compare with recordings of the TypeScript version.
  argus/docs/changes-from-ts.md lists the deliberate differences and the rare
  patterns that still differ.
  </details>

### 🪨 Build

- [`8510068`](https://github.com/r5n-labs/clis/commit/8510068) build(blood): build with Blood 0.0.25 (#262)
  <details>
  <summary>Details</summary>

  The current Blood refuses to work in a checkout that pins an older release,
  so everyone with an updated toolchain had to override the pin.
  
  The ownership check is stricter since 0.0.24: a text that is taken out of a
  borrowed value has to be cloned. That affects one function of hydra, one of
  argus and five tests of argus.
  
  Blood also tells EPERM from EACCES since 0.0.24. The tables of hydra and
  sisyphus that turn an error into the words of Node have a default arm, so the
  compiler did not point at them: sisyphus would have called a refused
  operation EIO. Both say EPERM now; before, they said EACCES.
  </details>

## ✨ 0.12.0 (2026-12-26)

### 🪨 Features

- [`ae30310`](https://github.com/r5n-labs/clis/commit/ae30310) feat(argus): add the Blood argus beside the TypeScript one (#252)
  <details>
  <summary>Details</summary>

  Adds the first part of argus in Blood at `argus/`, beside `packages/argus`.
  Nothing ships yet: the npm package stays the TypeScript one, and no release
  unit names the new directory.
  
  What works here:
  - Configuration, project files, the git snapshot and diff, the state store
    and its lock.
  - The syntax engine: tree-sitter's C runtime with the TypeScript, TSX,
    GDScript and Godot resource grammars, compiled in from vendored sources
    with checksums and licences.
  - Extraction and references for TypeScript.
  - Calls to the decision models, through `curl` with the key on its standard
    input.
  - Review data, snapshots, the handoff for agents and the HTML viewer.
  - The command line: help, suggestions, `init`, `config`, and `report list`,
    `show` and `export`.
  
  Checks:
  - 186 Blood tests, most of them against recordings of the TypeScript
    version. They also run in the `Blood` job on macOS, Linux x64 and Linux
    arm64.
  - Whole invocations were compared with the TypeScript CLI: exit code,
    stdout, stderr and the files left behind.
  - `argus/docs/changes-from-ts.md` lists the deliberate differences.
  
  Also:
  - `clikit`: a prompt for several choices can start with some of them ticked.
  - `@r5n/argus-viewer` is a private workspace that holds the source of the
    HTML viewer.
  </details>
- [`65ede62`](https://github.com/r5n-labs/clis/commit/65ede62) feat(ariadne): decide everything that waits for you in one place (#250)
  <details>
  <summary>Details</summary>

  Approving with ari no longer means copying task ids. A person sees
  everything that waits for them in one place, picks, and confirms once.
  
  What changes:
  - `ari approve` without an id lists all that waits for a person, in every
    worktree of the repository: untrusted commands, changed contracts, blocked
    questions and stages that need an approval. At a terminal it opens a
    picker.
  - `ari propose` lets an agent file the answer to a blocked question, or the
    reason for a changed contract. The person confirms the text instead of
    typing it. The screen says that an agent wrote it.
  - `ari approve --accept <code>[,<code>...]` records listed items by their
    short code, after one confirmation for all of them.
  - `ari install --presence` lets agents start the approval dialog. A person
    runs it once and confirms it with Touch ID or a security key. `ari
    uninstall --presence` takes it back.
  
  What stays guaranteed:
  - Only a person records a decision. ari itself enforces this; the shell hook
    is only early feedback.
  - While agents may start the dialog, only the method that was set up then,
    and for a security key only that key, records approvals, answers and
    contracts. A key press at a terminal records none of them, for the person
    either. It still trusts commands with `ari approve --config`.
  - A decision is refused when its task, contract or files changed while the
    confirmation waited.
  - Text from an agent is read with a closed schema and a size limit, and
    hidden characters are shown escaped.
  - `SECURITY.md` names the limits. An agent that gets past the shell hook has
    the rights of the account and can undo the setup.
  
  Also:
  - The size budget of the ariadne bundle goes from 900 KB to 950 KB; the
    bundle is 933 KB.
  </details>

### 🪨 Bug fixes

- [`3db7812`](https://github.com/r5n-labs/clis/commit/3db7812) fix: ship the licences of the Blood library with every binary (#251)
  <details>
  <summary>Details</summary>

  The native binaries of atlas, sisyphus and hydra compile in parts of Blood's
  library, which includes Unicode tables and code derived from other projects.
  Their licences ask for a notice, and the packages shipped none.
  
  - Every platform package now holds `BLOOD_NOTICES.md` (30 KB): the licence
    of Blood, its third-party notices and the Unicode licence.
  - `tools/blood/notices.sh` writes that file from the toolchain that
    `workspace.blood` pins. The `Blood` job runs it with `--check`, so a new
    toolchain cannot ship old notices.
  - `tools/blood/pack.sh` also takes a `notices` setting for a CLI that
    compiles in C sources of others. Argus will use it.
  
  Checked locally: the three release binaries build within their budgets, and
  the dry-run packs list the new file.
  </details>
- [`0aca712`](https://github.com/r5n-labs/clis/commit/0aca712) fix(tools): wait until npm shows a placeholder before deprecating it (#249)
  <details>
  <summary>Details</summary>

  `npm publish` now answers 202 and npm shows the version some minutes later.
  The script deprecated the placeholder at once, got a 404 and ended with an
  error, although the name was reserved.
  
  It now asks `npm view` every two seconds, for five minutes at most, and then
  deprecates. If npm still does not show the version, it says so and prints
  the settings; a second run only deprecates, as before.
  
  It also prints the `npm trust github …` command (npm 11.15 or later), which
  sets the trusted publisher without the website. That is how the nine new
  names were set up.
  
  A regression test hides the version from the first two views; without the
  wait it fails with the same E404.
  </details>

### 🪨 Tests

- [`f5c9830`](https://github.com/r5n-labs/clis/commit/f5c9830) test(tools): look for a unit's version only where a release writes it (#248)
  <details>
  <summary>Details</summary>

  The test that a release unit declares every file with its version also
  searched tests, fixtures and scripts, which hold versions of their own. When
  the release plan briefly had sisyphus at 1.0.0 (see #247), 49 more files
  matched and the release branch failed in CI, although develop was green.
  
  The search now leaves those folders and files out. Checked by hand: it
  passes with sisyphus at 1.0.0, and still fails when a source file outside
  the declared ones holds the version.
  </details>

## ✨ 0.11.0 (2026-12-26)

### 🪨 Smaller changes that came with the Blood hydra

#### Build

- [`0ba1bc8`](https://github.com/r5n-labs/clis/commit/0ba1bc8) build(tools): let a launcher package ship a file below its own directory (#246)
  <details>
  <summary>Details</summary>

  The launcher package of hydra ships dist/cli.js for services that hydra 2
  installed.
  </details>

### 🪨 Features

- [`b40ce83`](https://github.com/r5n-labs/clis/commit/b40ce83) feat(sisyphus): release sisyphus as native binaries (#245)
  <details>
  <summary>Details</summary>

  Retire the TypeScript packages/sisyphus and declare the Blood sisyphus as a
  release unit, as #227 did for atlas. The next release publishes
  @r5n/sisyphus as a small launcher with one binary package each for macOS
  arm64, Linux x64 and Linux arm64. Windows, Intel Macs and musl-based Linux
  have no binary and stay on @r5n/sisyphus@0.17.
  
  - The repository releases itself with the published sisyphus at the exact
    version in the root catalog, so a change to sisyphus cannot break the
    release that ships it.
  - packages/sisyphus/schema.json stays and refers to the new address, because
    existing configs name it.
  - The release jobs that build the binaries install the Bun and npm 11 that
    the sisyphus tests start.
  - The runner lock tests of hydra no longer wait for an exit event that Bun
    can emit before the listener hears it, which hung them on macOS CI.
  </details>
- [`49de0f4`](https://github.com/r5n-labs/clis/commit/49de0f4) feat(sisyphus): rewrite sisyphus in Blood (#212)
  <details>
  <summary>Details</summary>

  Sisyphus, the monorepo versioning and release CLI, becomes a native binary
  written in Blood at the repository root, following atlas. It keeps the
  features, error tags, messages and JSON documents of the TypeScript version;
  sisyphus/docs/changes-from-ts.md lists each deliberate difference.
  
  packages/sisyphus stays untouched and keeps releasing this repository. A
  follow-up removes it and makes the Blood version a release unit.
  
  - The interactive prompts live in clikit, where the other Blood CLIs can use
    them.
  - atlas and sisyphus share the packaging scripts in tools/blood; each keeps
    only a release.conf.
  - The tests read recordings of the TypeScript output instead of its sources.
  - CI tests, builds and dry-run packs sisyphus on macOS arm64, Linux x64 and
    Linux arm64. Nothing publishes yet.
  </details>

## ✨ 0.10.0 (2026-12-25)

### 🪨 Features

- [`e3a48a9`](https://github.com/r5n-labs/clis/commit/e3a48a9) feat(ariadne): confirm decisions with a security key or Touch ID (#238)
  <details>
  <summary>Details</summary>

  * feat(ariadne): parse SSHSIG signatures and record the presence platform facts
  
  ssh-keygen -Y verify accepts an sk signature whose user-presence flag is
  clear, and allowed_signers cannot require a touch, so ari must read the
  flag from the signature bytes itself before it can treat a signature as
  proof that a person touched their key. Add a pure parser of the SSHSIG
  blob and the PROTOCOL.u2f inner signature that returns error values on
  malformed input, so verify can never crash on a hostile record.
  
  Record in docs/design.md what the presence methods rely on, probed
  without prompting anybody: the JXA LocalAuthentication path and how the
  real ssh-keygen treats the flag, and list what only a person can settle.
  
  * feat(ariadne): add the presence service for confirming a person is there
  
  Approvals are to be confirmed by a key touch or Touch ID instead of a
  typed task id, which an agent with a pseudo-terminal can type and a
  pasted line can answer. Add the service that asks for that presence,
  before any command uses it:
  
  - a security-key challenge in the ari-presence namespace, verified
    against the configured key alone, whose user-presence flag ari reads
    itself; the key and its program must come from the global or system
    git config, so a repository cannot point ari at another key;
  - Touch ID through the absolute /usr/bin/osascript with a constant,
    biometrics-only script and the reason passed as an argument;
  - a raw-mode y/N line that discards typed-ahead input and refuses
    pastes, as the fallback speed bump.
  
  Selection takes the first available method, or only the one that
  ~/.ari/confirm.json names, never falling back; no environment variable
  or repository setting chooses one. Tests replace only the Touch ID
  provider and drive the key method with a stand-in sk signer and the
  real ssh-keygen, so none shows a dialog or needs a key.
  
  * chore(ariadne): plan keying config trust by repository and hash
  
  Config trust is keyed by the worktree path today, so every new git
  worktree, including each run worktree, starts untrusted even with the
  exact commands a person already trusted. Record the task contract and
  its reviewed design for keying trust by the git common directory with a
  set of trusted hashes.
  
  The task is blocked before implementation: its scope gained
  tests/cli/approve-terminal.test.ts after it started, because that test
  pins the revoke document the change extends, and only a person can
  accept that contract change.
  
  * feat(ariadne): key config trust by the git common directory and hash
  
  Trust in the commands of .ari was one record per worktree path, so
  every git worktree add, and every run worktree, started untrusted even
  when it held exactly the commands a person had trusted a minute
  earlier, and ari run patched its own worktrees by deleting and writing
  records. The approvals inbox needs one trust decision that covers every
  worktree of the clone.
  
  Key trust by the real path of the git common directory instead, with a
  set of trusted hashes per repository in
  ~/.ari/trust/repositories/<sha256>.json (mode 0600, atomic, under a
  lock, closed-key validation, at most 32 hashes). Status stays
  synchronous: the shared services/git-locations.ts reads .git, commondir
  and a linked worktree's back-link without starting git, and a .git file
  that git would not have written counts as no repository. A separate
  clone stays a separate repository, and a changed hash still asks again.
  
  For one minor version a grant also writes the legacy per-path record,
  and status also reads it and the main checkout's, so an older ari and
  trust it recorded keep working. Revoke removes the current hash (every
  hash when the configuration cannot be read) and the matching legacy
  records of the clone's worktrees, and its document gains repository.
  carryTrust writes and deletes nothing and reads the repository's trust,
  and ARI_TRUST_CONFIG=1 keeps working without a record for CI.
  
  The docs and SECURITY.md say that trust follows the repository and the
  hash, that a hash trusted once counts in every worktree whatever its
  scripts, and that the record is unsigned JSON, not a boundary against
  a local agent.
  
  * feat(ariadne): confirm ari approve with a security key or Touch ID
  
  A person could confirm a decision only with a key press at a terminal.
  That kept out people whose tools give ari pipes, such as Claude Code's
  `!` prefix, while an agent with a pseudo-terminal of its own could press
  the key itself.
  
  `ari approve <id>`, `--answer`, `--contract` and `--config --revoke` now
  use the strongest method that the machine offers: a touch of a security
  key, else Touch ID, else the same key press at a terminal as before. A
  key and Touch ID work with piped streams. Every method shows the same
  screen, and only its last line differs. A cancelled dialog or a key that
  does not sign fails with ApproveNotConfirmed and never falls back to a
  weaker method, because an agent could then choose the weakest.
  
  When decisions must be signed, the signature of a security key is itself
  the touch, so a decision costs one touch. Before the signing program
  starts, ari compares the decision with the state it was shown for (the
  stage, approver and tree, the question and answer, or the contract with
  its gates, locked files, tests and base) and refuses a difference.
  
  The task forms record in the worktree that holds the task and show its
  path, instead of refusing with TaskHeldElsewhere, so a person can approve
  a run worktree's task from the main checkout.
  
  Tests replace the Touch ID provider in two test-only entries and start
  every recording form through one of them, so no test shows a real dialog.
  The install test expected "untrusted" after a revoke; since trust is
  keyed by configuration hash the earlier configuration stays trusted, so
  the state is "changed".
  
  * fix(ariadne): sign only over the record that the person was shown
  
  A signature under decisions.signing names the contract hash, the gates
  hash and the base in force. Before signing a stage approval or an answer,
  ari compared the stage, approver and tree, or the question and answer,
  but not those three. A process that rewrote both the contract and its
  record after the screen was drawn could get a person's key to sign a
  contract that the person had not seen.
  
  Compare the record under every kind of decision with the one that was
  shown, and refuse a difference before the signing program starts.
  
  A cancelled dialog or a key that does not sign now also says that the
  trust record was kept when it ends a revoke.
  
  * build(ariadne): raise the bundle budget to 900 KB
  
  Presence confirmation, reading SSH signatures and repository-wide config trust add about 18 KB of code that runs, which brings the bundle to 887.5 KB, over the 880 KB budget. The startup and memory budgets stay: ari --version starts in 51.6 ms with 36.2 MB.
  
  * test(tools): record the 900 KB bundle budget of ariadne
  
  package-budgets.test.ts keeps a second record of every budget, so that one cannot move unnoticed.
  </details>

### 🪨 Refactoring

- [`0c88538`](https://github.com/r5n-labs/clis/commit/0c88538) refactor(blood): lay out the Blood CLIs by domain with a shared clikit package (#225)
  <details>
  <summary>Details</summary>

  * docs(blood): define the file layout of the Blood CLIs
  
  The Blood ports are flat directories of dozens of files. Write down the
  workspace, the shared clikit package and the per-CLI src/ folders before
  the ports are moved into them, with each rule checked against Blood 0.0.19.
  
  * feat(blood): add the root Blood workspace and the shared clikit library
  
  Every Blood port would otherwise copy atlas's fault, output documents,
  command-line shell, Sys service and test harness, and the copies would
  drift. clikit holds them once, generalised by a clikit.Info value that
  each CLI fills with its name, version, command docs, exit codes,
  retired paths and passthrough command, with 28 clikit: tests of its own.
  
  Blood allows a toolchain pin only in workspace.blood once one exists,
  so the pin moves to the new root workspace and every reader follows:
  the release script, the install test, the installer's message, and the
  Blood action, which now defaults to workspace.blood and, given a
  member's package.blood that pins nothing, reads the workspace above it
  as Blood does, so the release workflow's per-unit input keeps working.
  
  CI's Blood job checks and lints every member at the root and tests
  clikit before atlas. The layout guide gains what building it taught:
  the allow_ffi dependency, what domain/ may read, the commands/run/
  folder, one namespace per package and why clikit's script filters by
  prefix. Atlas's sources are untouched; the next task moves them.
  
  * refactor(atlas): lay the sources out by domain on clikit
  
  Atlas's 30 sources sat flat in atlas/ and kept their own copies of the
  shell that clikit now holds. Move them under atlas/src/ in the folders of
  docs/blood-layout.md and use clikit for faults, output documents, the Sys
  service, the argument scan, usage errors and the generic test helpers.
  
  Behaviour is unchanged: the same 118 test names pass. The release writes
  the version into src/cli/spec.blood, so the unit's versionFiles follow.
  
  * chore(ari): close the atlas layout task
  </details>

### 🪨 Build

- [`0b54dc0`](https://github.com/r5n-labs/clis/commit/0b54dc0) build(blood): build with Blood 0.0.23 (#242)
  <details>
  <summary>Details</summary>

  0.0.23 fixes loops that 0.0.21 and 0.0.22 miscompiled, so skip both and
  move the pin from 0.0.19 straight to it. The atlas release binary shrinks
  on the way, to 736,889 bytes on macOS arm64.
  
  The compiler cache now lives in ~/.cache/blood instead of .blood/ in the
  checkout. The layout rules and the note that macOS cannot link Linux
  binaries were checked again with this release and still hold.
  </details>

## ✨ 0.9.0 (2026-12-24)

### 🪨 Features

- [`fbbb122`](https://github.com/r5n-labs/clis/commit/fbbb122) feat(atlas): release atlas as native binaries (#227)
  <details>
  <summary>Details</summary>

  * feat(atlas): release atlas as native binaries
  
  @r5n/atlas on npm is still the TypeScript 0.8 line, although atlas has
  been rewritten in Blood and sisyphus can release a launcher and its
  platform packages as one unit. Declare that unit, so that the next
  release takes @r5n/atlas from 0.8.x to 0.9.0 and publishes binaries for
  macOS arm64, Linux x64 and Linux arm64.
  
  Retire packages/atlas, because a unit member may not share its name with
  a workspace package. Its changelog and logo move to atlas/.
  
  The unit stands at 0.8.3, the released version, because sisyphus derives
  the next version from it. VERSION in cli.blood is declared beside
  package.blood: a release that missed it would fail its own tests on the
  release commit. A test over the repository's config finds any file that
  records the version without being declared.
  
  Make the launcher name the supported platforms on Linux without the
  glibc loader, such as Alpine, where it blamed a missing package that a
  reinstall cannot add. Build the linux-x64 binary with BLOOD_CPU=generic,
  because Blood's default needs AVX2 and dies on older CPUs. CI checks
  both on Linux.
  
  Behaviour change: Windows, Intel Macs and musl-based Linux have no
  native binary and stay on 0.8, and the interactive menu is gone.
  
  * chore(ari): block the atlas release unit task on its contract
  
  The retired check also reads tools/CHANGELOG.md, whose released history
  names packages/atlas. Only a person can correct a started contract.
  
  * fix(ci): pull the Alpine image before judging the launcher's message
  
  The step captures stderr, where docker run also reports the progress of
  a first pull, so the launcher's correct message was not recognised. The
  stand-in docker of its test now reports a pull in the same way.
  
  * docs(atlas): state the glibc that the arm64 binary needs
  
  The arm64 binary needs GLIBC_ABI_DT_RELR as the x64 one does, so glibc
  2.36 and not 2.34. Record the size of the x64 binary built for the
  generic CPU as well.
  
  * fix(atlas): find a hoisted platform package and run under Rosetta
  
  The launcher looked for its platform package only in its own node_modules
  and beside itself. When a workspace holds two versions of @r5n/atlas, npm,
  Yarn 1 and Bun's hoisted linker nest the launcher but hoist the platform
  package to the root, so atlas exited 1 and advised a reinstall that could
  not help. It now walks up the directories, as Node resolves a package.
  
  A shell that Rosetta translates reports x86_64 on Apple silicon, so the
  launcher refused a Mac that its binary supports. It now asks
  sysctl.proc_translated before it calls the platform unsupported.
  
  The README also says that dash, the /bin/sh of Debian and Ubuntu, drops
  variables whose names are not shell identifiers.
  </details>
- [`93625fd`](https://github.com/r5n-labs/clis/commit/93625fd) feat(sisyphus): release native binaries as lockstep units with prebuilt platform packages (#213)
  <details>
  <summary>Details</summary>

  * feat(sisyphus): discover release units from the config
  
  Native CLIs ship through npm as a launcher package with one package per
  platform, and their manifests live outside the workspaces. A release unit
  names those manifests under one root so sisyphus can treat them as one
  package: one stone, one changelog at the root, every commit under the root
  and one node in the dependents graph. The unit is named after its launcher,
  the last member, and its members never enter the package map.
  
  This adds the validated units config, the domain type, discovery in the
  workspace scanner and the routing of commits and changelogs through the
  unit root. No release step changes yet.
  
  * feat(sisyphus): write release unit versions in lockstep
  
  A release unit keeps its version in every member manifest, in the exact
  pins between members and in files such as package.blood. Writing only
  the launcher would publish a launcher that pins platform versions that
  never reach the registry.
  
  The version writer now moves every one of those locations together,
  after checking that they all agreed on the old version, and records
  each original for rollback. Member manifests and version files become
  release-owned files, so the release commit, roll --pr and the dirt
  checks cover them. A roll refuses a unit that is out of lockstep before
  it changes anything, and publish-only refuses one whose files disagree
  with currentRelease through ReleaseVersionMismatch.
  
  * feat(sisyphus): tag and order release unit members
  
  A release unit ships every member to npm, so each member needs its own
  npm operation, artifact, registry and tag, and the launcher must come
  after the platform packages it pins. The provider release describes the
  product and stays one release for the launcher.
  
  The release now expands a unit into its members at the release
  boundary: the ledger, tags, pushes, npm operations and reports see the
  members in configured order with the launcher last, while changelogs,
  commit messages, stones and provider releases keep the unit. Ledger
  entries that the launcher's provider release covers carry an optional
  releasedBy, so completion still requires a provider release for every
  other package; ledgers without it parse as before. Resume regroups the
  members into their unit and refuses when the configured unit no longer
  matches what the ledger recorded.
  
  * feat(sisyphus): take release unit artifacts from prebuilt tarballs
  
  A release unit's platform packages carry native binaries that only
  their own runners can build, so the release job cannot build and pack
  them like a workspace package. It still has to guarantee that what it
  publishes is each member at the release version, made from the release
  commit, recorded before anything is published, and published with the
  launcher last.
  
  An npm release of a unit now skips the per-package build and npm pack:
  it removes the unit's declared outputs, runs the unit's prebuilt
  command once with SIS_PREBUILT_DIR, refuses when the command changed
  tracked source, and records the one tarball per member whose packed
  name, version and member pins match the release. The members publish
  in their configured order, so a failed platform package leaves the
  launcher unpublished until roll --resume finishes the rest. The unit's
  outputs join the declared build outputs, and the preflight, dry run
  and publish-only stop early when SIS_PREBUILT_DIR names no directory.
  
  * ci: build release unit binaries in the release workflow
  
  Sisyphus can publish a release unit from prebuilt tarballs, but nothing
  built the binaries, and Atlas's need the pinned Blood toolchain on each
  native runner while the publish must stay in release.yml, where npm
  trusted publishing is bound.
  
  A Release plan job reads the released units from currentRelease, a
  binaries matrix tests and builds each platform binary on its own runner
  with a freshly downloaded, digest-checked Blood (never a cached one,
  which another job could have written), and uploads it with a sidecar
  naming the commit and digest. The release job checks every sidecar
  against the release commit, exports SIS_PREBUILT_DIR and publishes as
  before.
  
  npm-bootstrap-placeholder.ts gives a person the one step trusted
  publishing cannot do: it reserves a new package name with a deprecated
  0.0.0 under the bootstrap dist-tag and prints the publisher settings.
  Ariadne Verify installs npm 11, because the release unit tests that the
  contracts check pack and publish with it.
  </details>

### 🪨 Bug fixes

- [`6296a85`](https://github.com/r5n-labs/clis/commit/6296a85) fix(tools): let an explicit bun test --timeout win over the preload's default (#228)
  <details>
  <summary>Details</summary>

  * fix(tools): let an explicit bun test --timeout win over the preload's default
  
  The preload called setDefaultTimeout(30_000), which outranks --timeout in
  Bun. Under --parallel Bun runs the preload in every worker for every file,
  so a command that asked for 60 or 180 s still stopped each test after 30 s;
  in one process the first file had the same problem. Slow ari run and verify
  suites therefore timed out whenever the machine was loaded.
  
  Bun shows a preload the flag in neither process.argv nor the environment,
  and bun:test cannot read the current limit, so test-setup.ts reads the
  process's own command line and sets its 30 s only when the run has no
  --timeout. Bun starts each worker with --timeout=5000 when nobody gave one,
  so that value counts as no flag.
  
  The new test starts real bun test runs over a fixture, and its three
  explicit-timeout cases fail on the previous preload. The root guide claimed
  that the default reaches the first file only, which holds only without
  --parallel.
  
  * fix(tools): read the test timeout in-process so a sandbox cannot hide it
  
  On macOS test-setup.ts asked /bin/ps for the run's command line. ps is
  setuid root and a sandboxed process may not start a setuid program, so
  tests started inside a macOS sandbox, as coding agents do, still replaced
  an explicit --timeout with 30 s.
  
  The preload now reads its own arguments through _NSGetArgc and _NSGetArgv
  with bun:ffi, which starts no other program. Linux keeps
  /proc/self/cmdline.
  
  Two new cases run the fixture inside sandbox-exec and fail on the previous
  preload. A third makes the command line unreadable and pins the fallback,
  which had no test: the run keeps 30 s and prints a warning with the
  reason.
  
  * docs(tools): place the test-timeout entry away from develop's edits
  
  Develop rewrote the guide entries on both sides of this one in #226, so
  git reported a conflict although neither side changed the other's text.
  The entry now follows the file-size check, with its wording unchanged.
  </details>
- [`dee2f54`](https://github.com/r5n-labs/clis/commit/dee2f54) fix(tools): let npm wait for the second factor and report every bad release sidecar (#226)
  <details>
  <summary>Details</summary>

  * chore(ari): resume building release unit binaries after #213 squash-merged them
  
  A person answered the block of build-release-unit-binaries-in-the-release-workflow:
  keep the contract and continue once #214 and #215 are on develop. The design
  records that answer, the review findings it now addresses, and why the frozen
  base, the merge commit of the squashed branch, has to move onto develop before
  the scope gate can pass.
  
  * chore(ari): move the release unit binaries task onto develop
  
  #213 squash-merged the task's code while it was blocked, so a person moved
  its frozen base to 93625fdf and answered the block. The record and the
  decision that the answer promoted belong with the work that resumes it.
  
  * fix(tools): run the placeholder's npm publish on the caller's terminal
  
  npm waits for the second factor only when its stdin and stdout are
  terminals. The bootstrap script captured both, so npm 12 failed with EOTP
  instead of waiting for the browser. Publish and deprecate now inherit the
  terminal; only npm view, whose E404 the script reads, stays captured. A
  failure names the npm command and its exit code and points at npm's own
  output, which is already on the screen.
  
  * fix(tools): report every bad release unit sidecar on a line of its own
  
  A sidecar that is not JSON ended verify without an ::error annotation, and
  a null one crashed it, so one bad artifact hid the state of the others.
  Each sidecar problem is now a line of its binary, and line breaks in a
  sidecar's values are escaped so that they cannot start a second line.
  
  * docs: correct the build check and latest dist-tag claims in the guides
  
  Since #215 the builder measures each CLI from a fresh process and widens
  the memory budget on Linux, so a contract may check bun run build. The
  registry points latest at the first version of a new name whatever --tag
  says, as the published Atlas placeholders show, so latest does not stay
  free for the first release.
  
  * chore(ari): finish building release unit binaries in the release workflow
  
  The implement and review stages passed, so the record carries their
  evidence for Ariadne Verify.
  
  * fix(tools): survive Ctrl-C and repair an undeprecated npm placeholder
  
  npm waits for the second factor without a time limit, so Ctrl-C is the
  only way out of a confirmation that never arrives. The terminal sends the
  signal to the script as well, which died with npm: the recovery text of
  an interrupted deprecation never printed, and an interrupted publish left
  its temporary directory behind.
  
  The script now lets Ctrl-C end npm alone and reports the interruption. A
  run for a name whose 0.0.0 is the placeholder without a deprecation
  deprecates it instead of refusing the name, which is the state of the
  five reserved atlas names on the registry.
  
  * ci(release): keep the release unit binaries for 30 days
  
  A release can wait 30 days for its approval, and "Re-run failed jobs"
  works for 30 days but rebuilds no binary that was built. The binaries
  expired after 7 days, so a later approval or recovery could never
  publish. They now live as long as the release state.
  
  * docs: describe the placeholder repair and the binaries' retention
  
  The guide said that latest names a deprecated 0.0.0, which holds only
  once the deprecation went through, and did not say what Ctrl-C or a
  second run does.
  
  * chore(ari): record the placeholder repair and retire two spent notes
  
  Two active entries were instructions to the finished release binaries
  task. One credited the Linux memory fix to #210 instead of #215 and
  asked the reader to wait for work that has merged.
  </details>
- [`bfbb117`](https://github.com/r5n-labs/clis/commit/bfbb117) fix(tools): time CLI startup after every build and give ariadne a 75 ms budget (#224)
  <details>
  <summary>Details</summary>

  * fix(tools): time CLI startup only after every package has built
  
  bun run build builds the five CLIs at once, and each builder timed its
  CLI's --version as soon as its own bundle was written, so the last
  packages were timed while the others still type-checked and bundled on
  the same runner. In one Build job atlas, hydra and sisyphus timed 33 to
  36 ms and ariadne, a second later, 55.5 ms against 41 ms in a quieter
  job, which made ariadne's budget fail at random.
  
  The root build now runs tools/builder/build-all.ts. It runs the parallel
  build with R5N_DEFERRED_STARTUP_DIR set, the builders queue their
  startup checks there, and the queued CLIs are timed one at a time once
  the whole build has exited, with the same probe, rounds, host scaling
  and messages; every failure is reported. A package built on its own
  still times itself straight after its build.
  
  * build(ariadne): raise the startup budget to 75 ms
  
  ari --version measured 49.5 to 55.5 ms on CI's macOS runners against
  60 ms. Profiling shows the cost is inherent to a single-file bundle of
  its size: of the 253 M instructions above Bun alone, 47 % parse code
  that --version never runs and 29 % instantiate it, and lazy imports
  inside one file recover only about 6 % of wall time. ari stays one
  executable file until it moves to Blood, so give it a 75 ms budget,
  35 % over the worst recorded reading.
  
  The tools guide's host-scaling examples follow the new figure, and a
  test reads every package's budget constants and checks the guide's
  examples against startupTimeBudgetMs, so they cannot drift again.
  </details>
- [`bc412ee`](https://github.com/r5n-labs/clis/commit/bc412ee) fix(tools): judge CLI startup against the host's own Bun startup (#220)
  <details>
  <summary>Details</summary>

  * fix(tools): judge CLI startup against the host's own Bun startup
  
  CI's macOS runner fails ariadne's 60 ms startup budget at random: in the
  failing jobs the fastest of 25 runs is still 64 to 76 ms, and every other
  CLI is slower by the same factor, so the whole runner is slower for the
  job and no statistic over its samples recovers a fast host's figure.
  
  The probe now times a reference program that only starts Bun before each
  of 7 CLI runs per round, and the builder scales a package's time budget
  by how much slower than the reference runner the host starts Bun, never
  below the package's own budget. The budgets, the fresh-probe memory
  measurement and the Linux memory allowance are unchanged.
  
  * fix(tools): set the reference Bun startup from CI's measured figures
  
  The pull request's first CI run measured Bun alone at 7.5 to 9.6 ms on a
  fast macOS job, with ariadne at 46.0 ms. A 12 ms reference left a band of
  moderately slow hosts unscaled where ariadne already exceeds 60 ms, so the
  reference is 10 ms, the top of the fast job's range. Linux runners start
  Bun in 4 to 6 ms and stay unscaled.
  
  * docs(tools): describe the scaled startup budget in the README
  
  The README still said the builder runs a CLI five times and judges the
  best run against a fixed budget. It now describes 7 runs per round, the
  run of Bun alone before each, and a time budget that grows on a slower
  host and never shrinks, and leaves the figures to AGENTS.md.
  
  * fix(tools): cap the host scale of the startup budget at twice
  
  The host scale multiplied the whole budget without an upper limit, so
  contention noise in the reference or a Bun release that starts slower
  widened the budget without bound, and a real regression would pass on
  exactly the slow jobs. The scale is now capped at 2, so ariadne gets at
  most 120 ms on any host, which still covers the 85.1 ms slowest CI job.
  
  A failing reference run threw inside the probe, so the build reported
  the probe's exit code and a stack trace; the probe now reports it like a
  failing --version run, with the reference's own exit code and stderr.
  The reference is plain JavaScript, so its timing pays no transpile that
  a bundled CLI does not pay.
  
  New builder tests slow every Bun start through a working-directory
  bunfig preload to pin that the scaled, capped budget is the one the
  builder judges and rounds against, and pin the failing reference.
  
  * test(tools): let the scaled-budget wiring test tolerate a busy round
  
  In the parallel macOS Test job the fixture CLI, delayed by 100 ms with
  every other Bun start, stayed over the 200 ms capped budget for three
  rounds and passed only in the fourth, so the assertion of exactly one
  round failed although the build passed. The margin under the capped
  budget was the delay itself, which the loaded runner used up.
  
  The delay and the package budget are now 250 ms, so the CLI has 250 ms
  of margin under the capped 500 ms, and the test asserts fewer runs than
  all five rounds: judging or rounding against the unscaled budget still
  fails it.
  </details>

### 🪨 CI

- [`14f97e4`](https://github.com/r5n-labs/clis/commit/14f97e4) ci: run the required checks on the release PR's head commit (#221)
  <details>
  <summary>Details</summary>

  * ci: run the required checks on the release PR's head commit
  
  release-pr.yml pushes sisyphus/release and opens the release PR with
  GITHUB_TOKEN, whose events start no workflow except workflow_dispatch and
  repository_dispatch; its pull_request runs of ci.yml wait as
  action_required. The release PR therefore showed no checks, stayed
  blocked by the develop ruleset and was merged with an admin bypass.
  
  After roll --pr reports created or updated, release-pr.yml now dispatches
  ci.yml on sisyphus/release (actions: write), so every required check runs
  on the branch's head commit under its usual name. ci.yml accepts
  workflow_dispatch, and Release Check and Ariadne Verify run on it too.
  Ariadne Verify resolves its base in a step of its own: the pull request's
  base on pull_request, and the default branch's tip, read anonymously
  with git ls-remote, on a dispatched run, so a dispatch verifies what a
  pull request to develop would and takes no base from its caller. A
  release commit carries no task, so its verify reports nothing to verify.
  
  * ci: dispatch the release PR's CI from a job of its own
  
  The dispatch gave the whole release-pr job actions: write, although that
  job runs bun install with dependency lifecycle scripts and keeps the
  workflow token in .git/config for the push. A dispatch-ci job that needs
  release-pr now reads the roll's status from the job's output and alone
  holds actions: write; it runs no checkout or install, and release-pr
  keeps only contents: write and pull-requests: write.
  
  ci.yml's concurrency group now includes the event, so a dispatched run
  on develop or main no longer cancels that branch's push run, while a
  newer dispatch on sisyphus/release still cancels the superseded one. A
  test pins the whole block, and the guide names the group and the
  recovery when a cancelled or failed Release PR run pushed the release
  branch but never dispatched its CI.
  </details>

### 🪨 Chores

- [`3ba552c`](https://github.com/r5n-labs/clis/commit/3ba552c) chore(deps): bump the dependencies group across 1 directory with 7 updates (#206)
  <details>
  <summary>Details</summary>

  * chore(deps): bump the dependencies group across 1 directory with 7 updates
  
  Bumps the dependencies group with 7 updates in the / directory:
  
  | Package | From | To |
  | --- | --- | --- |
  | [@biomejs/biome](https://github.com/biomejs/biome/tree/HEAD/packages/@biomejs/biome) | `2.6.10` | `2.6.11` |
  | [@types/bun](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/HEAD/types/bun) | `1.4.5` | `1.5.0` |
  | [@types/react](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/HEAD/types/react) | `19.3.3` | `19.3.4` |
  | [gettext-parser](https://github.com/smhg/gettext-parser) | `10.0.1` | `10.0.4` |
  | [lefthook](https://github.com/evilmartians/lefthook) | `2.3.2` | `2.3.3` |
  | [typescript](https://github.com/microsoft/TypeScript) | `7.0.2` | `7.1.2` |
  | [web-tree-sitter](https://github.com/tree-sitter/tree-sitter/tree/HEAD/lib/binding_web) | `0.27.2` | `0.27.3` |
  
  
  
  Updates `@biomejs/biome` from 2.6.10 to 2.6.11
  - [Release notes](https://github.com/biomejs/biome/releases)
  - [Changelog](https://github.com/biomejs/biome/blob/main/CHANGELOG_v1.md)
  - [Commits](https://github.com/biomejs/biome/commits/@biomejs/biome@2.6.11/packages/@biomejs/biome)
  
  Updates `@types/bun` from 1.4.5 to 1.5.0
  - [Release notes](https://github.com/DefinitelyTyped/DefinitelyTyped/releases)
  - [Commits](https://github.com/DefinitelyTyped/DefinitelyTyped/commits/HEAD/types/bun)
  
  Updates `@types/react` from 19.3.3 to 19.3.4
  - [Release notes](https://github.com/DefinitelyTyped/DefinitelyTyped/releases)
  - [Commits](https://github.com/DefinitelyTyped/DefinitelyTyped/commits/HEAD/types/react)
  
  Updates `gettext-parser` from 10.0.1 to 10.0.4
  - [Release notes](https://github.com/smhg/gettext-parser/releases)
  - [Changelog](https://github.com/smhg/gettext-parser/blob/main/CHANGELOG.md)
  - [Commits](https://github.com/smhg/gettext-parser/compare/v10.0.1...v10.0.4)
  
  Updates `lefthook` from 2.3.2 to 2.3.3
  - [Release notes](https://github.com/evilmartians/lefthook/releases)
  - [Changelog](https://github.com/evilmartians/lefthook/blob/master/CHANGELOG.md)
  - [Commits](https://github.com/evilmartians/lefthook/compare/v2.3.2...v2.3.3)
  
  Updates `typescript` from 7.0.2 to 7.1.2
  - [Release notes](https://github.com/microsoft/TypeScript/releases)
  - [Commits](https://github.com/microsoft/TypeScript/compare/v7.0.2...v7.1.2)
  
  Updates `web-tree-sitter` from 0.27.2 to 0.27.3
  - [Release notes](https://github.com/tree-sitter/tree-sitter/releases)
  - [Commits](https://github.com/tree-sitter/tree-sitter/commits/v0.27.3/lib/binding_web)
  
  ---
  updated-dependencies:
  - dependency-name: "@biomejs/biome"
    dependency-version: 2.6.11
    dependency-type: direct:production
    update-type: version-update:semver-patch
    dependency-group: dependencies
  - dependency-name: "@types/bun"
    dependency-version: 1.5.0
    dependency-type: direct:production
    update-type: version-update:semver-minor
    dependency-group: dependencies
  - dependency-name: "@types/react"
    dependency-version: 19.3.4
    dependency-type: direct:production
    update-type: version-update:semver-patch
    dependency-group: dependencies
  - dependency-name: gettext-parser
    dependency-version: 10.0.4
    dependency-type: direct:production
    update-type: version-update:semver-patch
    dependency-group: dependencies
  - dependency-name: lefthook
    dependency-version: 2.3.3
    dependency-type: direct:production
    update-type: version-update:semver-patch
    dependency-group: dependencies
  - dependency-name: typescript
    dependency-version: 7.1.2
    dependency-type: direct:production
    update-type: version-update:semver-minor
    dependency-group: dependencies
  - dependency-name: web-tree-sitter
    dependency-version: 0.27.3
    dependency-type: direct:production
    update-type: version-update:semver-patch
    dependency-group: dependencies
  ...
  
  Signed-off-by: dependabot[bot] <support@github.com>
  
  * fix(deps): adopt the Biome, TypeScript and Bun types bump
  
  Dependabot's bump to Biome 2.6.11, TypeScript 7.1.2 and @types/bun 1.5.0
  failed Lint, Type Check and Build. Biome now prints short unions on one
  line, so six files are reformatted. @types/bun 1.5.0 types a spawnSync
  exit code as number | null, null when a signal ended the child, so the
  startup probe now reports which signal ended a --version run instead of
  an exit code of null, and the test helpers throw on a signal-ended child
  so their callers keep a numeric exit code.
  
  ---------
  
  Signed-off-by: dependabot[bot] <support@github.com>
  Co-authored-by: dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>
  Co-authored-by: Ice <chillios@duck.com>
  Co-authored-by: Ice <17621507+ice-chillios@users.noreply.github.com>
  </details>

## ✨ 0.8.0 (2026-12-23)

### 🪨 Features

- [`e78b843`](https://github.com/r5n-labs/clis/commit/e78b843) feat(atlas): rewrite atlas in Blood as a native binary with per-platform npm packages (#209)
  <details>
  <summary>Details</summary>

  * feat(atlas): port init, profiles and export to Blood
  
  Atlas is the first R5N CLI to move to Blood, so the new atlas/ project
  at the repository root sets the pattern for the others: one native
  binary with no runtime, std.cli for parsing, typed Fault values with a
  specific _tag for every expected failure, and tests that substitute
  std services (MemFs, Env.Fixed, Stdio.Capture) or spawn the built
  binary in temporary directories.
  
  This step ports the configuration model (discovery, the ownership trust
  check, the closed schema, layer merging and resolution), the dotenv
  parser and serialiser, init, profiles, export with its private
  link-or-rename writer, help suggestions and the JSON contract. Usage
  errors no longer repeat what the user typed, and stdout failures other
  than a closed reader now exit 1. atlas run follows in its own task;
  packages/atlas stays until the Blood build is released.
  
  * feat(atlas): port run with signal forwarding to Blood
  
  atlas run is the command whose signal behaviour the TLA+ work pinned
  down, so the Blood port keeps it: TERM, HUP, USR1 and USR2 are always
  forwarded once; with a terminal the command stays in Atlas's process
  group and Ctrl-C and Ctrl-\ are left to the terminal; without one the
  command gets its own session and group, INT and QUIT are forwarded
  too, and a forwarded signal that ends the command is sent on to what
  it left behind.
  
  The loop polls a std.sys.Signals watcher and waits for the child in
  10 ms slices, opening the watcher before the spawn so an early signal
  is delivered once the child exists, and closing it only after the
  leftover group has been signalled. The group signal goes through a
  small atlas.Groups service over ProcSys, because Process.kill refuses
  process groups. When a profile sets PATH, Atlas looks the command up
  on that PATH itself. Tests spawn the real binary with sh recorders,
  detached or under the system script command.
  
  * build(atlas): package the Blood atlas for npm with per-platform binaries
  
  The Blood atlas is one native executable per platform, so @r5n/atlas
  follows esbuild: a main package whose optional dependencies are
  @r5n/atlas-darwin-arm64, -linux-x64 and -linux-arm64, each carrying
  only its binary, and npm and Bun install the one the machine can run.
  
  The main package's bin is a POSIX sh launcher that resolves its own
  links, finds the platform package nested or as a sibling, and execs the
  binary, resolving it in a subshell so the caller's environment reaches
  Atlas unchanged. A JavaScript shim would stay between the caller and Atlas and
  break the once-only signal delivery of atlas run; a postinstall would
  not run under bun add -g.
  
  build-release.sh builds with the pinned toolchain, pack.sh stages and
  checks the four packages and only ever runs npm pack, and
  launcher-test.sh exercises npm, Bun and pnpm-like layouts. The release
  and CI wiring this still needs is written down in atlas/docs/release.md.
  
  * ci(atlas): build and test the Blood atlas on macOS and Linux
  
  The Blood port had only been built and tested on a Mac, and the
  Ariadne Verify job could not re-run the atlas tasks' checks because its
  runner had no Blood.
  
  A composite action, tools/github/blood, installs the toolchain that
  atlas/package.blood pins from the anomalyco/blood release, checks the
  archive against a SHA-256 committed in its install script before
  extracting it, and caches ~/.blood by version and platform. A Blood
  job runs the checks, the suite, the launcher test, the release build
  and a pack dry run natively on macos-15, ubuntu-24.04 and
  ubuntu-24.04-arm, and Ariadne Verify installs Blood the same way.
  build-release.sh now enforces the 1.5 MB size budget itself, so CI,
  pack.sh and a release job share it.
  
  * docs(atlas): record the binary sizes from the first Blood CI run
  
  The Linux binaries had never been built, so the size table had no
  Linux rows. The first Blood job built all three platforms: 785,663
  bytes on macOS arm64, 870,912 on Linux x64 and 764,696 on Linux arm64,
  well under the 1.5 MB budget. This also records the finished task.
  </details>

### 🪨 Bug fixes

- [`b979246`](https://github.com/r5n-labs/clis/commit/b979246) fix(tools): measure startup memory from a fresh probe and give Linux its shared pages (#215)
  <details>
  <summary>Details</summary>

  * fix(tools): measure CLI startup memory from a fresh probe process
  
  On Linux a child's ru_maxrss includes the peak memory of the process
  that spawned it, because the child shares its parent's address space
  until it execs. The builder spawned '<cli> --version' itself after it
  had type-checked and bundled, so CI's Linux 'Ariadne Verify' job read
  93.6 MB for ariadne and failed the 48 MB budget, while the bundle uses
  about 47 MB when a small process starts it.
  
  The builder now starts builder/startup-probe.ts, which runs the CLI and
  reports each run's time and peak RSS as JSON, on every platform. The
  budgets and error messages are unchanged; a new test holds 256 MB in the
  test process and fails against the old builder on Linux.
  
  * fix(tools): allow Linux its shared pages in the startup memory budget
  
  With the probe measuring the CLI's own memory, CI's Linux x64 Ariadne
  Verify job measures ariadne at 51.8 MB peak RSS against its 48 MB budget,
  while the same bundle uses 31 to 34 MB on macOS and the released 0.13.0
  measures the same on Linux arm64. Linux's ru_maxrss counts the shared
  libraries and page cache that the CLI maps, so the gap is the platform,
  not the CLI.
  
  The builder now adds a fixed 12 MB allowance to every package's memory
  budget on Linux only, so ariadne's 48 MB becomes 60 MB there and stays
  48 MB elsewhere, and the failure message names the budget it applied.
  An allowance rather than a flat 60 MB keeps a deliberately impossible
  budget failing in Linux Tests and leaves argus's 64 MB budget intact.
  No package's build.ts changes.
  </details>

## ✨ 0.7.0 (2026-12-23)

### 🪨 Features

- [`f732ca1`](https://github.com/r5n-labs/clis/commit/f732ca1) feat(ariadne): show failing command output and progress in ari verify (#202)
  <details>
  <summary>Details</summary>

  CI's Ariadne Verify job runs ari verify --base. When a re-run check
  failed, its log said only that the check exited with 1, so a maintainer
  could not tell a real failure from a flake. A job killed by its timeout
  left no verify output at all, because verify prints its report once, at
  the end. Explaining a real Linux-only failure needed another job's log.
  
  Under --base and --all, each failing checks, invariants, regression or
  command gate now carries failing: one entry per re-run that missed its
  expectation, with the command's last 60 lines (at most 8 KiB) of
  output. The tail is redacted like a recorded tail, without the local
  tier, and each line is redacted again as a log viewer shows it, without
  its colour codes. A first line that the 8 KiB limit cut is replaced by a
  marker, so no part of a cut secret is printed. The regression gate keeps
  the setup, @base and HEAD runs that it discarded before.
  
  The text report prints each tail after the gate's details, behind a
  gutter, with hidden characters escaped and the legacy workflow-command
  bracket broken, so a command's output cannot act as an Actions workflow
  command. A run that an earlier task already showed is named, not
  printed again. A passing gate's JSON is unchanged.
  
  One progress hook, threaded through runSpecs and runConfigSpecs as an
  optional argument, writes a stderr line before each command that verify
  or replay starts and after each one that missed its expectation, in
  text and JSON mode alike. A hung command now leaves its name in the log.
  ari check, ari done and ari run pass no hook, and plain ari verify
  starts no command, so their output is unchanged.
  
  ari verify --replay renders its tails with the same gutter and escaping
  and writes the same progress lines; its JSON stays raw. The reference,
  design notes, README, SECURITY.md and the CI guide describe the new
  output and its limits.
  
  Finishing the task ran ari's sleep pass, which archived 20 facts,
  patterns and gotchas that none of the last 25 done tasks used.
  </details>

### 🪨 Bug fixes

- [`52cf1ad`](https://github.com/r5n-labs/clis/commit/52cf1ad) fix(sisyphus): carry an unpublishable release into the next release PR (#204)
  <details>
  <summary>Details</summary>

  * chore: add the ari contract for carrying an unpublishable release forward
  
  A release PR merged after develop moved left 0.12.1 stranded: publish-only
  refused it only after the approval gate and 24 minutes of tests, and the next
  release PR run skipped the release commit. The contract fixes the scope, the
  locked files, the criteria and the checks for carrying such a release into
  the next release PR and for failing a stale release commit before a reviewer
  is asked, so the design stage starts from a frozen plan.
  
  * fix(sisyphus): carry an unpublishable release into the next release PR
  
  When a release PR merges after develop has moved past its cut, publish-only
  refuses the merge commit, and the next roll --pr skipped because the only
  commit since lastStone was the release commit. The release was stranded and
  its changes never reached npm.
  
  roll --pr now judges develop's currentRelease at the commit that merged it,
  in a temporary worktree, and when publish-only can never accept it carries
  its archived stones into the next release PR, which bumps again from the
  unpublished versions. The PR body names the commit it was prepared from and
  any carried release. release.yml gains a read-only Release source job that
  runs the publish-only dry run before the release environment asks for
  approval, so a stale release fails fast with its typed tag. release-pr.yml
  now runs on release commits too.
  
  * test(sisyphus): give the follow-up release's clone a git identity
  
  Four guard cases of roll-pr-stale.test.ts land a follow-up fix from a fresh
  clone of the fixture's origin, which had no user.email or user.name. macOS
  derives an identity from the account's full name, but the ubuntu-latest
  runner account has none, so the commit failed with 'Author identity unknown'
  and Linux Tests and Ariadne Verify reported those cases as failed. The clone
  now gets the same test identity as the submodule fixture, through one helper.
  </details>

### 🪨 CI

- [`ba68e5f`](https://github.com/r5n-labs/clis/commit/ba68e5f) ci: run ari verify against the base of every pull request (#198)
  <details>
  <summary>Details</summary>

  * chore: add the ari contract for an ari verify job in CI
  
  Since the pre-push ari verify stopped re-running commands, CI's ari
  verify --base is the boundary that re-runs a task's checks, invariants
  and command gates, but this repository's CI never runs it. The contract
  covers a pull-request-only Ariadne Verify job that runs ari from the
  base commit's source outside the checkout, its tests and the two
  guides, with checks that the new job can itself re-run on a runner.
  
  * ci: run ari verify against the base of every pull request
  
  Since #195 the pre-push ari verify re-runs no command: it still checks
  what git can prove, but it leaves every contract check, invariant,
  regression gate and command gate to CI's ari verify --base. This
  repository's CI never ran it, so nothing compared a pull request's ari
  records and contracts with git or re-ran the commands its tasks froze.
  
  Add an Ariadne Verify job that runs only on pull requests, on
  ubuntu-latest with a 45-minute limit. It checks out the head with full
  history, fetches the pull request's base commit anonymously from the
  base repository, extracts that commit's tree under the runner's temporary
  directory, outside the checkout, and installs its dependencies there with
  a frozen lockfile and up to three attempts. It then starts the base
  tree's ari with verify --base and the base SHA from the checkout, so a
  change to ari never judges itself. The Bun flags --no-env-file and
  --config=/dev/null keep the checkout's .env and bunfig.toml out of the
  verifier's own process. ARI_TRUST_CONFIG=1 is set on that step only;
  the job already runs the pull request's own install and tests, has only
  contents: read and uses no secret.
  
  The job builds nothing, installs no npm and adds no action. It is not a
  required check yet. The workflow tests pin its structure and run its
  fetch, extract, install and verify scripts in git fixtures, and the two
  guides describe it.
  </details>

## ✨ 0.6.0 (2026-12-10)

### 🪨 Features

- [`de78459`](https://github.com/r5n-labs/clis/commit/de78459) feat: scope down every CLI with merged commands and guided help (#165)
  <details>
  <summary>Details</summary>

  * chore: ignore local env files
  
  Keep .env and .env.* out of the repository, except the .env.example template, so a local token cannot be committed by accident.
  
  * chore: refresh the lockfile after the hydra 2.0.1 release
  
  The release commit bumped packages/hydra/package.json to 2.0.1 but left
  bun.lock at 2.0.0, so every bun install rewrote it.
  
  * feat(core): add command tiers, suggestions and retired commands
  
  The CLI surface tasks build on core to hide machine-called commands,
  point users at the command they probably want and fail clearly on
  names they remove. Until now help was one flat list that ignored state,
  a removed name fell through to an unbounded did-you-mean, and hydra
  copied core's routing to classify requests before the CLI starts.
  
  - defineCommand takes a tier (primary, advanced or internal). Global
    and group help split commands into Commands, More commands and,
    under help --all, Internal commands, share one column width and
    count hidden commands in the footer. The menu lists primary commands
    and opens advanced ones under More commands.
  - defineCli takes a suggest hook. Core runs it for global help and
    before the menu inside the JSON-mode output guard, with a 150 ms
    budget, banditypes validation, single-line control-character
    escaping and at most three entries. Any failure means no
    suggestions, and cli.main exits after a hook that is still running.
  - defineCli takes retired paths, validated when the CLI is defined,
    which fail with exit 2, the RetiredCommand tag and a hint naming the
    replacement or the entry's own hint.
  - The CLI document of --help --json gains suggestions and retired, and
    every command description gains its tier.
  - Did-you-mean is capped by edit distance, prefers prefix matches,
    never names retired commands and now covers unknown long options.
  - help <leaf> <argument> resolves like -h <leaf> <argument>.
  - resolveRequest exposes the routing decision, so startup code no
    longer re-derives it.
  
  Behaviour change: unknown commands get fewer did-you-mean hints, help
  <leaf> <argument> exits 0 where it exited 2, and the CLI JSON document
  gains fields. No CLI adopts tiers, a hook or retired paths here; each
  CLI task wires its own.
  
  * fix(core): exit after hooked help and align the help forms
  
  A suggest hook that returned within its budget but left a timer, watcher
  or socket open kept bare help and --help --json alive after the document
  was written, because cli.main only exited through the lifecycle when the
  hook was abandoned. Global help now exits that way whenever a hook ran.
  
  The help <path> form matched retired paths and walked subcommands over
  every positional, including words after -- and after --all, so it
  disagreed with -h <path> and <path> --help. It now takes the same leading
  words as the other forms, skipping --all, and resolveRequest shares that
  logic so it keeps agreeing with routing.
  
  The unknown-option did-you-mean offered --json on commands that do not
  support it, and following the hint failed. Candidates now leave --json
  out unless the command sets json: true.
  
  The README example suggested a command the example CLI does not define.
  New tests pin the menu writing to stdout after a hook ran, the plural
  footer and the internal-last ranking of tied did-you-mean candidates.
  
  * feat(argus): send Clef models to self-hosted System One endpoints
  
  Clef and Clef Flash could only run on Cloudflare Workers AI, although a
  self-hosted System One service answers the same questions with the body
  that TypeSafe returns. CLEF_API_URL with CLEF_API_KEY now moves clef, and
  CLEF_FLASH_API_URL with CLEF_FLASH_API_KEY moves clef-flash, to such a
  service through the System One client, with the key sent as the Bearer
  token and the request model clef or clef-flash. Each model reads only its
  own pair, so one host never receives another host's key, and an unset URL
  keeps the model on Workers AI exactly as before.
  
  The URLs come from the environment only, because the config lives in the
  reviewed project and could otherwise redirect the key and the source. URL
  validation moves from providers/typesafe/endpoint.ts to a shared
  providers/endpoint.ts so that all three URL variables follow one set of
  rules; the TypeSafe messages and hint keep their bytes, and the Clef hint
  says that unsetting the variable sends the model back to Workers AI.
  endpointIdentity now covers Clef models, so answers from a self-hosted URL
  get their own cache identity while the Workers AI identities, pinned as
  constants, keep their bytes and existing caches stay valid.
  
  Ariadne passes the URL variables to every argus step, since they decide
  which cached answers match, and the Clef keys to the run step only. The
  trust prompt names them; the trust hash covers only the config, so
  existing trust records stay valid. The ari tests set the Clef variables
  explicitly so that a developer's own environment cannot leak into them.
  
  The stone bumps @r5n/argus and @r5n/ariadne minor.
  
  * test(argus): pin the Clef request identities and the key trimming
  
  Review found three gaps in the Clef endpoint change. The Clef request
  identity test recomputed its expected value with the same fingerprint
  functions it guards, so a change in how a request is hashed would have
  invalidated existing Workers AI receipts without a failure. The test now
  compares against the hex computed on the base commit, for clef, its
  @cf/cloudflare alias and clef-flash, and checks that a Clef URL changes it.
  
  The models guide said a key containing whitespace is refused, but argus
  trims the key first, as it does for TypeSafe and Cloudflare. The guide now
  says so, and the endpoint tests show that a padded key is sent as the
  trimmed bearer token while a tab inside the key is refused.
  
  The ariadne design still described one endpoint URL and credentials for
  the whole run mode; it now names the three URL variables and says that
  only the argus run step gets the keys.
  
  * chore: add repository argus rules and deterministic lint checks
  
  The owner asked for restrictive review rules that every contributor and
  agent shares. The committed .argus/config.json encodes the AGENTS.md rules
  a model can judge as 25 questions in batch-friendly groups, without the
  comment presets that contradict the no-comments rule. Argus state beside
  it is gitignored so that Ariadne's argus-backed review accepts the config.
  
  Rules a program can decide no longer depend on a model: Biome now rejects
  zod and its subpaths in source and test files, and lint:size fails CI on
  any tracked .ts or .tsx file over 1000 lines. The root biome.json skips
  .ari, whose records ari formats itself.
  
  Tests pin the Biome restrictions, the file-size script, the CI step, the
  argus config and plan, and the guide rows; the argus tests take the plan
  command from argus's self-description, so they pass before and after the
  argus surface task renames it.
  
  * test: tighten the argus plan guard and make Biome probe names unique
  
  The guide guard matched the bare substring "argus check", which the
  Quick Reference label "Preview a diff's argus checks" also contains.
  Once argus-command-surface retires the check command, the guard would
  have failed on that label even after the planned swap of the command
  cell, so the follow-up could not get away with changing only the
  command row and the tools guide. The markers now match whole words,
  and a new test swaps each guide's plan command for the other form to
  pin that the label never trips the guard.
  
  The Biome probes derived file names by replacing "@" and "/" with "-",
  so "zod/v4-mini" and "zod/v4/mini" wrote the same file and the first
  was never linted. Losing the exact paths entry for a require of
  "zod/v4-mini" would then have gone unnoticed. Names are now
  URI-encoded, and probes refuse to overwrite an existing file so a
  future collision fails loudly.
  
  * feat(core): take a lone dash as the value of a string option
  
  `atlas export --out -` is the conventional spelling for writing to
  stdout, but the parser refused any next token that starts with a dash,
  so it failed with `--out needs a value`. A string option now takes
  exactly `-` as its next value; number options and every other token
  that starts with a dash still need an inline value, as before.
  
  No argv that parsed before changes meaning: some argv that failed with
  `needs a value` now reaches the command's own validation instead.
  
  * feat(atlas): merge the profiles commands and export to stdout with --out -
  
  Atlas had a nested `profiles` group whose `show` failed from the menu on
  its required positional, two export output flags that excluded each
  other, and an `init --force` that replaced a real config with an empty
  skeleton. `atlas profiles [profile]` now returns the former list or show
  document, `profiles list` and `profiles show` are retired with a hint
  naming the replacement, `--out -` replaces `--stdout`, and `--force` is
  gone from `init`.
  
  Two defects in the same commands are fixed. `atlas export` with no
  profile to apply wrote an empty `.env` and exited 0; it now fails with
  AtlasNothingToExport and writes nothing. Filesystem failures surfaced
  raw errors that named a temporary file, and several expected failures
  shared the generic Exit tag without a hint; they now carry
  AtlasUnknownProfile, AtlasProfileCycle, AtlasInvalidConfig,
  AtlasOutputNotFile, AtlasOutputExists and AtlasWriteFailed, with hints,
  causes and the requested path.
  
  `atlas init` below a directory that already holds a project config still
  writes its config, and now warns on stderr that the ancestor's profiles
  are hidden from there down, because the nearest config wins.
  
  Behaviour change: scripts calling `profiles list`, `profiles show`,
  `export --stdout` or `init --force` fail with exit 2; `--out=-` now
  prints instead of writing a file named `-`.
  
  * feat(atlas): suggest the next command in help
  
  Help was the same in a fresh directory, in a project without profiles
  and in a project with default profiles, so users had to work out the
  next step themselves. A suggest hook now loads the configs as every
  command does, after the same trust check, and suggests up to three
  commands: `atlas init` without a config, `atlas profiles` when a config
  is unusable, empty or names an undefined default, and `atlas run` once
  profiles exist. It never reads env or secret files, runs nothing, and
  never suggests `atlas init` inside a configured project, where a nested
  config would hide the project's profiles.
  
  * docs(atlas): document the merged commands, suggestions and error tags
  
  The README and the reference still showed `profiles list`, `profiles
  show`, `export --stdout` and `init --force`. They now describe the four
  commands, `--out -`, the refused empty export, the warning for a nested
  `init`, the suggestions help shows for each state and the error tags
  scripts can match.
  
  * chore: add the stone for the atlas command surface
  
  Bumps @r5n/atlas minor. The release note lists every migration in prose
  under "Behaviour change:", as the repository squash-merges and a
  breaking marker would turn the release into a major.
  
  * docs(atlas): list the NUL value and encoding error tags
  
  The error tags table claimed to list every failure with its own _tag, but
  export also fails with AtlasNulValue for a resolved value holding a NUL byte
  and AtlasInvalidEncoding for an env or secret file that is not UTF-8. A script
  written from the table would have treated both as the generic Exit tag.
  
  * feat(sisyphus): fold the command surface into five commands
  
  Sisyphus had fifteen command nodes: eight top-level commands, two of
  them groups with seven leaves, and several modes that only differed by
  one flag. The surface is now check, version, stone and roll as primary
  commands and init as an advanced one, so help and the -i menu show what
  people actually run.
  
  - sis stone takes stone ids with --merge, --delete, --message and
    --verbose, and opens a picker in a terminal instead of printing the
    list first.
  - version --from-pr --url replaces sis pr and never prompts; an
    undetermined bump exits 1 with a hint naming --bump.
  - roll --pr replaces sis actions release-pr, runs before the release
    state exists and keeps its own JSON document; every bare Bun.$ call
    now goes through runInContext and git diff --cached --quiet treats
    exit codes other than 0 and 1 as failures.
  - init --ci all|create-stone|release replaces sis actions init; a
    GitLab partial selection keeps the other workflow's jobs and an
    unsupported provider fails with UnsupportedCiProvider.
  - roll --dry-run reports the changelog entry each file would receive,
    replacing roll --preview and --keep; --no-commit and check --config
    are gone, and the CI templates live under src/ci.
  - init records a missing baseline on an existing config, version errors
    name --from-commits, and flag conflicts of the touched commands exit 2.
  
  Behaviour change: the removed paths are core retired entries that exit
  2 with a hint naming the replacement, and the generated workflows and
  release-pr.yml now call version --from-pr and roll --pr.
  
  * feat(sisyphus): suggest next commands in help from local files
  
  Bare sis and sis --help now show up to three next steps for the state
  of the current directory: a broken config, an interrupted release,
  missing setup, pending stones, the release baseline and the CI
  workflows, in that order. A new user in a fresh repository sees one
  suggestion, sis init, instead of a list of commands to choose from.
  
  The hook is synchronous and reads files only, so help never runs Git
  or reaches the network and the same state always prints the same
  suggestions. It finds the Git directory through a .git directory or a
  gitdir: file so linked worktrees see their own release ledger, stops
  its walks at 32 levels and the repository root, reads at most 50
  workflow files and their first 64 KiB, and drops only the row whose
  input it cannot read.
  
  * docs(sisyphus): document the five commands and migrating from 0.15
  
  The README, the command reference, the configuration and GitHub Actions
  guides and the package guide still described sis pr, sis actions and the
  stone subcommands. They now describe the five commands, the help
  suggestions, roll --pr, init --ci and the exit code rules, and the
  command reference gains a migration table from 0.15 so people who know
  the old paths, or whose workflows still call them, find the replacement
  without reading the source.
  
  * chore(sisyphus): record a minor stone for the command surface
  
  The command surface change retires commands and options that scripts
  and CI workflows call, so it ships as a minor release of
  @r5n/sisyphus with the behaviour change and the upgrade step spelled
  out in the stone.
  
  * fix(sisyphus): suggest regenerating CI when any generated workflow is outdated
  
  The CI suggestion read only the first pin among the generated workflows,
  so a repository with one current and one outdated workflow was reported
  as installed and help never offered to regenerate it. Take the first pin
  that differs from the running version instead, as the design specifies.
  
  * test(sisyphus): pin that version --from-pr never prompts for a bump or packages
  
  Every from-PR case ran without a terminal and with --yes, a path that
  never prompted even in 0.15, so a returning bump select or package
  multiselect would have gone unnoticed. Run the CLI with a stubbed
  terminal and record which prompts it opens.
  
  * test(sisyphus): reach the ignored and filtered-out version selection checks
  
  The filtered-out case stopped in the package scan because its filter
  matched nothing, and no CLI case reached the ignored-package check, so
  both exit-1 branches were untested at the boundary. Also pin the exit
  code of a message without a selection, which is now a usage error.
  
  * docs(sisyphus): correct version exit codes and complete the 0.15 migration notes
  
  A message without a package selection now exits 2, not 1, and the
  migration section left out the short sis pr flags that change meaning
  under version, the stone delete JSON change and what replaces roll
  --keep and --no-commit.
  
  * refactor(sisyphus): drop workflow labels and a tag message nothing reads
  
  The workflow names and descriptions only fed the retired actions init
  multiselect, and version no longer passes its own invalid tag message,
  so both were dead. Module-internal constants stop being exported.
  
  * chore(hydra): remove the unused tart and guest scripts
  
  The scripts under assets/tart and assets/guest belonged to the virtual machine drivers that Hydra 2.0 dropped. Nothing references them and package.json never published them, so they only suggested an isolation Hydra no longer offers.
  
  * feat(hydra): merge commands, tier the help and suggest next commands
  
  Hydra 2.0 had 21 runnable command paths, several of them thin variants
  of another. The new surface has 13 commands in the core tiers: init,
  start, stop, status and logs are primary, the rest advanced, and
  supervise internal, because installed services call it by name.
  
  create folds into start --create [--count n], which registers up to the
  target count and then starts the whole profile. reconcile folds into
  cleanup --registrations, which compares with GitHub before it deletes
  anything locally or remotely. Bare service, profile and alerts show the
  state, and their flags change it: service install --dry-run writes the
  definition, profile <name> --default or --remove picks the mode, and
  alerts <discord|command> sets a sink while alerts --test sends one. The
  nine old paths are core retired entries, so they exit 2 and name the
  replacement. Because a retired path wins over a profile name, init
  refuses the names list, remove and default and names a new profile main.
  
  Startup now classifies a request through core resolveRequest and the
  command's own flags rather than path prefixes, so read-only modes of the
  merged commands run beside another home and retired or unknown paths
  reach the core usage error without reading config.json. Help suggests up
  to three commands from a file-only snapshot of the home.
  
  The change also fixes three verified bugs: a runner id given twice ran
  twice, a stop that timed out left desired running so the supervisor
  restarted the runner, and service uninstall ignored failing systemctl
  disable and daemon-reload. JSON mode no longer repeats the text reports
  of status, remove, profile and service install on stderr. gitlab and
  windows now fail at config load, init stops writing overwrite and run,
  and logs --open and alerts test --burst are gone.
  
  The bundle grows to 201.6 KB after sharing the provisioning hint, so
  MAX_CLI_SIZE_KB rises from 200 to 212.
  
  * docs(hydra): document the merged commands and the upgrade from 2.0
  
  README, the reference and schema.json now name only the new command
  forms, and docs/upgrading.md maps each removed path to its replacement,
  so the old forms live on one page that the docs-links test reaches from
  both entry points. The reference folds the reconcile section into
  cleanup, start --create into start and stop, and describes the merged
  profile, service and alerts commands, the help suggestions and the read
  modes allowed beside another home. schema.json drops gitlab and windows
  and marks overwrite and run as ignored.
  
  The command-surface test pins the tiers, the hidden supervise, the nine
  retired paths through every help form, and that these documents name no
  retired form. The Hydra AGENTS guide replaces the READ_ONLY_COMMANDS
  rule with the resolveRequest classification and the suggestion rules,
  and SECURITY.md drops the clause about driver isolation that no longer
  exists.
  
  * chore(hydra): add the stone for the 2.1.0 command surface
  
  One minor stone for @r5n/hydra. Its description states each behaviour change in prose, among them that hydra init <url> --force now writes main and leaves a default profile unchanged, and names the raised MAX_CLI_SIZE_KB, so the release notes tell script authors what to change.
  
  * fix(hydra): record desired: stopped for every runner stop was asked to stop
  
  The design says stop records the user's intent for every runner it was
  asked to stop. Only RunnerStillStopping failures were recorded, so a
  runner that failed any other way, such as RunnerDirectoryMoved, kept
  desired: running and the supervisor kept restarting a runner the user
  had stopped.
  
  * fix(hydra): make the profile removal and reprovisioning hints runnable
  
  The profile --remove consent hint put the name before --remove, so for a
  profile named default, list or remove it suggested a retired path that
  exits 2. Putting the option first reaches every profile name. The logs
  and runner-process hints suggested a bare hydra start --create, which
  tops up the default profile rather than the runner's own one.
  
  * refactor(hydra): drop the unused HOME_ARG and ProceedTexts.refusal
  
  The startup rewrite strips --home before classification, so HOME_ARG has
  no users, and merging reconcile into cleanup left service uninstall as
  the only proceedWith caller, which never sets a refusal text.
  
  * fix(hydra): leave a record refused for a moved directory untouched on stop
  
  Recording desired: stopped for every requested runner also rewrote a
  record that stop refuses with RunnerDirectoryMoved, which breaks the
  guarantee that a refused record leaves config.json unchanged. The
  regression test now fails stop through ps, a failure after the guard,
  so it still pins that the user's intent is recorded.
  
  * feat(argus): fold the command surface into run, report, init and config
  
  Argus had 22 command paths across six top-level commands, several of
  which did the same thing through different flags (check and run, report
  batch and report create --llm, report html and report create --html), and
  nothing told a newcomer which one to run next.
  
  run --dry-run replaces check with the same JSON document; report show
  takes review and evidence IDs; report export [n] [--html [path]] replaces
  report batch and report html; report verify <file> replaces verify
  --import; argus config prints the effective configuration without a
  terminal and keeps its menu in one; config preset <names...>, config
  question <group> [id] [--file] [--remove] and config set <key> <value>
  replace the nested leaves. Every removed path is a core retired entry that
  exits 2 with RetiredCommand and names its replacement, and argus --help
  suggests the next command from small state files only, without Git.
  
  A file that a grammar cannot parse is now listed in skipped instead of
  failing the whole plan, and gives no change target. The config loader,
  editor, init, transport, git and report writers keep the causes they used
  to drop, and config set names the setting it rejects. Questions from the
  removed comments and tests presets keep their review queues.
  
  Ariadne starts argus run --dry-run and argus report verify, reads skipped
  and warns once for each changed file that argus could not parse. The root
  and tools guides name the new plan command.
  
  Behaviour change: the removed command paths and the comments and tests
  presets now exit 2 with a hint; scripts must use the replacements above.
  
  * docs: describe the new argus commands and how to migrate from 0.6
  
  The guides still taught check, verify --import, report batch, report html
  and the nested config leaves, which now exit with a retired-command
  error. Rewrite the quick start, task table and JSON notes of the argus
  README around run --dry-run, report export and report verify, add a
  migration table with script translations, and update the review,
  configuration, execution, models, source and Ariadne guides, including
  skipped files and the self-hosted Clef model label. The Ariadne README,
  reference and design and SECURITY.md name the commands that ari now
  starts and the warning for a skipped changed file.
  
  * fix(argus): report the model ID again for self-hosted Clef endpoints
  
  The command surface change also replaced the model field of every JSON
  document, saved run report and snapshot, and the progress line, with a
  label such as "clef-flash (CLEF_FLASH_API_URL)" whenever a Clef URL
  variable was set. The owner never approved that label: it was only a
  proposal awaiting confirmation, and it is in neither the design nor its
  acceptance criteria. It also broke the promise that run --dry-run --json
  prints the document that check --json printed.
  
  The model field and the progress line name the model ID again, the Clef
  endpoint test expects it as before, and the docs and the release note no
  longer describe the label.
  
  * fix(argus): ask for the Git base in report verify and reject a blank path
  
  argus verify --import <file> asked for the Git base of change questions in
  a terminal. Its replacement, report verify <file>, takes the file as a
  positional, and cli-core turns ctx.interactive off whenever a positional is
  given, so the same call exited 2 with "Change questions require --base".
  That also broke the help suggestion "argus report verify <template>" for
  such configs. The base prompt now follows canPrompt, while the template
  picker still needs ctx.interactive.
  
  A blank file positional reached readJson and failed with exit 1 and
  "Cannot read valid JSON from ", where verify --import "" was a usage
  error. It is a usage error again, and the boundaries tests pin both blank
  forms.
  
  * fix(argus): name keepRunReports once in config errors
  
  parseConfig wrapped runReportLimit in setting(), which prefixes the field
  name, while runReportLimit's message already starts with it, so a bad
  value in a config file read "keepRunReports: keepRunReports must be an
  integer between 1 and 1000". The config parser now calls runReportLimit
  directly, as config set does, and the test pins the whole message.
  
  * test(argus): cover init with a regular file as the config's parent
  
  The init regression test only placed the regular file two levels above
  the config, where Bun's recursive mkdir reports ENOTDIR. With the file as
  the direct parent Bun reports EEXIST, the code that used to lead to the
  misleading never-overwritten hint, and the design names exactly that
  case. Both depths are now checked.
  
  * test: plan with argus run --dry-run in the repository tests
  
  The repository tests chose between argus check and run --dry-run from
  argus --help --json so that they passed in either merge order with the
  argus command surface change. That change is now on this branch and
  argus no longer lists check, so the check branch could never be taken
  again. The tests use run --dry-run directly and keep argus check only as
  the retired form that the guides must not name.
  
  * refactor(argus): keep single-use helpers private
  
  templateProgress and shellArgument were exported when they moved, but
  only their own modules use them: the help reader has its own size-bound
  template reader, and other modules only call shellCommand.
  
  * docs: pair argus 0.7 with its Ariadne release and translate config set
  
  The design asks both READMEs and the release note to say that argus and
  Ariadne must be upgraded together: an older Ariadne starts argus check,
  which argus 0.7 rejects with exit 2, and the new Ariadne fails against
  argus 0.6 on the unknown run --dry-run option. The argus migration table
  also lacked the config set translation the design requires, although
  config set without both its key and its value now exits 2 instead of
  prompting.
  
  The Ariadne page of the argus docs said that a skipped changed file fails
  ari review --argus; it stays a warning, also with --argus, as the code
  does.
  
  * docs(core): say where the interactive menu lifts the stdout redirect
  
  The README said the redirect stays in place under cli.main, but the menu lifts it before it opens, so a hook still running after the budget writes to the menu's terminal until the process exits.
  
  * fix(ariadne): keep brace globs whole in ari new --scope, and leave amend to people
  
  `ari new --scope "src/{a,b}/**,docs/**"` split the list at every comma, so
  the brace glob became two broken patterns. It now uses splitGlobList, as
  `ari note --scope` already does, which splits only at commas outside braces
  and brackets; this is what the MCP tool's array gave before the tool goes.
  
  The spec-driven specify stage told the agent to run `ari amend`, which only
  people may run. The session-start hook is about to print stage instructions
  at every start, so the text now asks a person to run ari amend and approve.
  
  * feat(ariadne): switch Claude Code's auto memory off with its hooks
  
  Where ari is installed it is meant to be the agent's one memory. Claude
  Code's own auto memory keeps a second, unreviewed MEMORY.md per project,
  outside the gates and outside the rule that no private fact goes into a
  note.
  
  Installing the Claude Code hooks now adds "autoMemoryEnabled": false to
  .claude/settings.json when the key is absent, also in a file that the
  install creates, and records it in <git-path>/ari/settings-keys.json with
  mode 0600. A value that someone set, true or false, is left alone and not
  recorded. Uninstalling the hooks gives an untouched file back byte for byte;
  after an edit it removes the key only while the receipt lists it and its
  value is still false, and clears the receipt either way. Other agents get no
  settings key.
  
  ari doctor gains a "Claude Code auto memory" check: the environment variable
  decides first, then the local, project and user settings files in Claude
  Code's order, reading the main checkout's local settings from a linked
  worktree. The test helpers blank the variable and CLAUDE_CONFIG_DIR so that
  the caller's environment cannot change the results.
  
  * feat(ariadne): give every agent the next action, rules and memory at session start
  
  With the MCP server and the skills going, the session-start hook is the
  one channel that reaches every agent at every start, and Claude Code skips
  AGENTS.md whenever a CLAUDE.md hides it. Printing only the context pack or
  the brief left out the loop, the people-only commands and how to use ari's
  memory.
  
  session-start now prints the context pack or the brief as before, then a
  Next: line with the instruction of `ari next` and a Run: line with its
  commands (Wait: with the person's command for a blocked task), four fixed
  rules and four fixed memory lines that name the committed locations of
  notes. Each part is built on its own: an error leaves only that part out
  and names it on stderr, and an unreadable .ari/ gives a fault line that
  points at `ari doctor`, so the answer is never empty where ari is
  installed. A repository whose hook file registers ari but that has no
  .ari/ is told so; elsewhere the hook still allows silently.
  
  pre-compact no longer fails the hook when the sleep pass fails: it keeps
  the snapshot, allows, and names the failure and `ari sleep` on stderr.
  
  The fixtures capture the hook files that ari 0.7 wrote, so the tests pin
  that the registrations stay byte for byte the same.
  
  * feat(ariadne): remove the MCP server, the skills and ari setup
  
  ari reached agents through four channels at once: the AGENTS.md block, the
  hooks, a hand-written MCP server and seven skills, with ari setup as a
  launcher for one of them. Every MCP tool called the function behind a CLI
  command, and the skills repeated what the block and the help already say,
  so each channel was one more copy to keep honest. The hooks and the CLI now
  carry everything.
  
  ari mcp, ari skills and ari setup are retired core commands: with any
  subcommand or option, and through ari help, they exit 2 with
  RetiredCommand and a hint that names the way forward. ari install and
  ari init lose --mcp, --skills and --scope, the scope step, the mcp and
  skill rows, the claude-user-mcp and skill-twice warnings, the MCP
  self-check and the ari setup next step; init now names ari new. The managed
  AGENTS.md block drops the skills paragraph and the repository-specific
  worktree rule, names ari note and ari context as memory with the rule that
  no private fact goes into a note, and keeps the snapshot before a design
  approval.
  
  ari 0.7 repositories stay cleanable. A legacy module reads and removes,
  but never writes, the MCP entries, TOML block, skills and receipts that 0.7
  installed, and reads Claude Code's state file without editing it. ari
  doctor reports them as legacy checks, ari install warns with
  legacy-integrations, bare ari and ari --help --json suggest the uninstall
  command, and ari uninstall --mcp --skills (with --scope user for the home
  directory) gives the files back byte for byte. ari uninstall also removes
  the auto memory key and reports it as a memory row.
  
  ari doctor drops the ari mcp serve check and the MCP and skill coverage,
  says so when no hooks are installed, warns with "Claude Code instructions"
  about a CLAUDE.md in or above the repository that hides AGENTS.md (as
  install's new agents-md-skipped warning does), and skips its memory checks
  under their real names. The CLAUDE.md import follower moves from the setup
  launcher into doctor.
  
  The tests that drove the MCP server, the skills and the launcher go; new
  ones pin the retired commands, a CLI path for every MCP tool, the absence
  of MCP and skill writes, and the 0.7 cleanup against bytes captured from
  0.7.
  
  * docs(ariadne): document the hooks-only channel, auto memory and the move from 0.7
  
  The README, the reference and the design notes still taught the MCP server,
  the skills and ari setup. They now describe the hooks, the AGENTS.md block
  and the CLI as the whole interface for agents, the session-start text, the
  auto memory key and its doctor check, the instruction-file warning, the
  retired commands and the 0.7 legacy checks and cleanup.
  
  The README gains "Claude Code auto memory", which says that a committed
  setting reaches everyone who opens the repository in Claude Code,
  "Tuning ari to a repository", which replaces what the ariadne-setup skill
  taught, the privacy rule for notes, and "Migrating from 0.7"; the reference
  repeats the migration and maps every MCP tool to its command. The package
  guide's module map, the root README row and the security policy follow:
  the policy drops the MCP read tools and the setup launcher and says that ari
  only reads Claude Code's state file.
  
  * chore(ariadne): lower the bundle budget to 432 KB and add the minor stone
  
  Without the MCP server, the skill texts and the setup launcher the bundle
  is 404.73 KB, so the 512 KB cap no longer catches a regression. The new cap
  is the measured size rounded up to the next 16 KB, plus 16 KB.
  
  The stone releases the change as a minor version of @r5n/ariadne.
  
  * fix(ariadne): keep the session-start answer when the configuration cannot be opened
  
  session-start is the one hook event that catches every error, but it
  only caught the errors of its two built parts. A .ari/config.json that
  the file system refuses to open (no read permission, or a directory in
  its place) made reading the configuration throw outside the JSON parse,
  so the project finder rethrew it and the hook exited 1 with an empty
  answer, without the rules, the memory lines or the fault line that names
  ari doctor.
  
  Opening the project is now guarded as well. Where .ari/ sits beside a
  .git entry above the payload's cwd, or the agent's hook file registers
  ari, the answer is the fault line with the fixed parts and stderr names
  the fault; elsewhere the hook still gives the agent's allow answer.
  
  * fix(ariadne): remove the auto memory key ari wrote after its hook entries went
  
  Uninstall removed the autoMemoryEnabled key only together with ari's
  hook entries. When those entries had already gone from
  .claude/settings.json, the managed file saw nothing to remove, so the
  key that ari wrote stayed while its receipt was cleared, and nothing
  could remove it afterwards. ari uninstall reported the kept key as
  changed by the user although its value was still false, and bare ari
  uninstall did not plan the Claude Code target at all.
  
  Removing the hooks now also strips the keys that the receipt lists and
  that still hold the recorded value, in the preview and on disk, before
  the receipt is cleared. A target whose only trace is that receipt is
  part of a bare uninstall, and ari hooks uninstall reports the file as
  updated when only the key went.
  
  * fix(ariadne): align doctor's instruction and auto memory checks with install
  
  Doctor's "Claude Code instructions" check is meant to be the condition
  of install's agents-md-skipped warning, which install raises only when
  Claude Code is among the agents. Doctor warned in a repository with
  only another agent's hooks, so it now requires ari's Claude Code hooks
  as well as the AGENTS.md block.
  
  Install computed the hidden instruction files before AGENTS.md existed,
  and a missing AGENTS.md counted as nothing to hide, so the first
  ari install --init never raised agents-md-skipped although it writes the
  block that an existing CLAUDE.md then hides. A missing AGENTS.md now
  counts as not reached, and an import that names it still reaches it.
  
  The passing "Claude Code auto memory" detail now says, as the warnings
  do, that managed settings and --settings are not checked, because both
  outrank the file that made it pass.
  
  * refactor(ariadne): drop the helpers that the removed installers left unused
  
  The MCP and skill installers and the setup launcher were the only users
  of the integration target lookups, of legacyMcpPath, of detectBinary's
  PATH environment and of whichAbsolute, and doctor's AGENTS_FILE copied
  the constant of the AGENTS.md module. Removing them keeps the legacy
  layer to what uninstall and doctor still call.
  
  * docs(ariadne): add tuning to the reference and name the narrower checks
  
  The reference pointed at the README for "Tuning ari to a repository"
  and did not mention the subdirectory CLAUDE.md that the instruction
  check leaves out. It now has its own tuning section, which the
  migration steps link to, and the doctor row says that the instruction
  check needs ari's Claude Code hooks and skips subdirectories. The README
  and the reference also cover the configuration that cannot be opened
  and the key that uninstall removes after the hook entries went.
  
  * chore(ariadne): describe the behaviour changes in the release stone
  
  The changelog that sisyphus writes from the stone did not flag what
  changes for users. The description now marks each part with
  "Behaviour change:": the retired commands, the options that install
  and init lose with their changed JSON documents, the session-start
  text and the auto memory key. The message and the minor bump stay.
  
  * fix(ariadne): stop an expired hook decision's git processes instead of exiting
  
  When a permission decision ran past its 20-second limit, ari hook printed
  the ask document and then called process.exit, which commands must never
  do and which left the git processes of the abandoned decision running as
  orphans. repo.ts now keeps the git children it starts, the hook stops them
  once the decision has expired and refuses to start new ones, and the
  command returns normally, so the process exits by itself with code 0 and
  a complete answer on stdout.
  
  * feat(ariadne): merge the task, decision and memory commands, and fold init and hooks into install
  
  ari had 30 top-level commands in one flat list: six verbs on the same task
  noun, three people-only decisions apart from approve, init and the hooks
  group duplicating install, and fifteen paths for memory. The owner asked
  for fewer commands whose behaviour flags choose.
  
  - ari task lists, shows and, with one of --new, --ready, --start (which
    readies a draft first) or --block, creates, readies, starts and blocks.
  - ari approve holds every decision that only a person makes: a stage, an
    --answer to a blocked task, an accepted --contract and trust in the
    configured commands (--config [--yes | --revoke]); --config --revoke now
    removes the record before it reads .ari/.
  - ari memory takes over knowledge, sleep and snapshot with one mode flag,
    and ari verify --replay takes over replay.
  - ari install creates the configuration and the AGENTS.md block whenever
    either is missing; without a terminal and without layer flags it writes
    nothing else, --agent <names> --hooks and --git-hooks install or refresh
    hooks, and every report gains agents and gitHooks, which replace hooks
    list and agents detect.
  - The commands are tiered, hook and scope are internal, and the 27 removed
    paths are retired entries whose people-only hints name a person.
  - The shell hook denies every mode of ari approve, ari memory --restore and
    the people-only words of older binaries; the session-start rules and
    memory lines, the managed block (with run outcomes' rule for contract
    edits), the specify instruction and every hint name the new forms, and
    agent-facing texts ask a person to accept a changed contract.
  - Smaller findings: the hook payload's parse error is kept as the cause,
    safeDefaults catches only UsageError, ACTIVE_FILE is one constant, search
    scores use a named decimal count, shared command strings live in
    domain/commands.ts, and text output says AGENTS.md block.
  
  * feat(ariadne): suggest the next command from the task state and the setup
  
  Bare ari and ari --help showed the same list whatever the repository's
  state, so people had to know that a blocked task needs an answer or that a
  fresh clone needs ari install. The suggest hook keeps the rows for what ari
  0.7 left, then adds one state row from nextAction over files read without
  git (install, doctor for a broken file, an accepted contract, check, an
  answer, next, start, task or task --new) and setup rows for a missing or
  outdated AGENTS.md block, missing or outdated agent hooks, untrusted
  commands and Claude Code's auto memory, which shares doctor's decision.
  
  Core's 150 ms budget cannot stop a synchronous hook, so the hook bounds its
  own work: with a task active in this worktree it reads only that task's
  files, and otherwise it leaves the state row out past 100 contracts or
  2 MiB of task and pack files, and reads no file over 256 KiB. It finds the
  state directory and the main checkout of a linked worktree from the .git
  file and commondir, so the same files always give the same lines.
  
  * docs(ariadne): document the merged commands and check every command the docs name
  
  The README, the reference, the design notes, the package guide, SECURITY.md
  and argus's Ariadne guide now name ari task, ari approve, ari memory, ari
  verify --replay and the ari install forms that replace init and the hooks
  group, describe the suggestions and the people-only commands, and keep the
  old forms only in the "Migrating from 0.7" tables and in the shell hook's
  deny lists. The migration step for Claude Code's auto memory key now names
  ari install --agent claude --hooks, because a bare ari install no longer
  touches hooks.
  
  command-drift.test.ts walks the --help --json tree for every inline code
  span and fenced line that starts with ari, for the session-start text, the
  managed block, ari next and the source's quoted commands, and fails on a
  retired path, an unknown command or an undeclared option; a fixture proves
  that it reports each kind.
  
  * chore(ariadne): add the minor stone for the merged command surface
  
  The release notes describe each behaviour change in prose, with the old
  forms and their replacements, so the bump stays minor.
  
  * fix(ariadne): say that a readied draft stays ready when its start fails in git
  
  ari task <id> --start readies a draft before it starts it, and the design
  requires that a failed start says the task stays ready. Only an Exit got
  that note: a plain error from git, such as a failing worktree listing,
  reached the person without it, so they could not tell that the draft had
  already changed to ready. Every failure after a successful ready now says
  so, and a plain error also gets a hint to run the start again.
  
  * fix(ariadne): name ari task --block in the hint for an empty blocking question
  
  The hint still said "Pass --reason <text>", an option of the retired
  ari block that ari task does not declare. It now names the form that
  reaches this check, ari task <id> --block <question>, and asks for a
  question for a person, as the other texts do.
  
  * refactor(ariadne): drop dead helpers and share the store layout with suggestions
  
  requireText in commands/shared.ts and GIT_HOOK_NAMES lost their last
  callers with the retired lifecycle commands and ari hooks list. The
  suggestion reader kept its own copies of the task directory, the state
  directory and the contract and record extensions; it now imports them
  from the store, so it cannot drift from what ari itself reads.
  
  * fix(ariadne): say AGENTS.md block in the instruction-file warning
  
  The doctor warning and the reference still said "ari's block" and "the
  ari block", which read as the retired ari block command. The rest of
  the surface already says AGENTS.md block.
  
  * chore(ariadne): drop the retired ari init from the scope-reduction stone
  
  The scope-reduction stone releases in the same minor as the command
  surface, which retires ari init and ari new. Its note still described
  ari init's flags and JSON and named ari new as the next step, so the
  changelog would contradict itself.
  
  * fix(ariadne): claim a task under a lock that every worktree shares
  
  ari task --start checked that the worktree was free and that no other
  worktree held the task, then ran several git commands before it wrote the
  record and the pointer. Two starts at the same time both passed the checks:
  two worktrees held one task, or one worktree ended with two active records
  and a pointer that named only one of them.
  
  The claim now happens under a lock in the common git directory, and both
  checks run again under it before the record and the pointer are written.
  
  * fix(ariadne): finish only the stage of the task that ari run drives
  
  After each turn ari run completed whatever task the worktree's pointer
  named. When the pointer named another task, the run evaluated that task,
  spent its attempts and reported them under its own id.
  
  completeStage now takes the id it expects and refuses a pointer that names
  another task, so the run stops with an error and records nothing for
  either task.
  
  * fix(ariadne): choose the task before ari run starts it
  
  ari run started or adopted its task before it knew whether the task could
  run. A blocked task that no worktree held came back from ari next as one
  to adopt, so the run wrote the pointer and spent a full agent turn on a
  task that waits for a person; with --task the same task was refused at
  once. And with an empty routing.default, the run checked only the routed
  stages, started the task and then failed at the first unrouted stage,
  leaving the task active.
  
  The run now picks its task without changing anything, refuses a blocked
  one, checks the agent of every stage of the task's pack that is still
  ahead, and only then asks for trust and starts or adopts the task.
  
  * fix(ariadne): keep the done result when the sleep pass after it fails
  
  finishStage ran the sleep pass after completeStage had already written the
  record as done, cleared the pointer and removed the journal. A pass that
  failed, for example on a knowledge entry that a merge left with conflict
  markers, made ari done and ari run exit 1 with only the error, and running
  ari done again said that no task was active.
  
  The pass is now best effort, like the automatic snapshot: its failure
  becomes a warning on stderr, sleep is null and the outcome stays done.
  ari run also prints the warnings of every stage it finishes, which it used
  to drop, so a snapshot that cannot be written is no longer silent there.
  
  * fix(ariadne): end ari run waiting when only a person can pass the stage
  
  The run started another agent turn after every failed attempt, also when
  the only failing gate was an approval or the review fallback to one. No
  agent can pass those, so each retry was a full session that spent an
  attempt, until the task was blocked with "attempt budget exhausted"
  instead of asking for the approval.
  
  Its prompt also told the agent not to edit .ari/ other than the task
  contract. That forbade the design that the design and explore stages ask
  for, and invited an edit of the frozen contract, which made the next ari
  done throw and the run exit with an error and no report.
  
  The run now ends waiting, with no further turn, when every failing gate is
  one that only a person passes (waitsFor approval), and when the contract or
  the gates changed after they were frozen (waitsFor contract), keeping the
  turns it ran. The report gains reason and waitsFor, the frozen-gate refusal
  carries the tag FrozenGatesChanged, and the prompt's rule now reads: under
  .ari/, edit only the task's design, and its contract only when the stage
  asks for it.
  
  * fix(ariadne): write an answer's decision only with its record
  
  ari approve <id> --answer checked the status on a record read without the
  lock, wrote the decision entry and only then updated the record. When the
  update failed, because another answer came first or the lock timed out, the
  command exited 1 but the decision stayed in .ari/knowledge, where context
  packs presented it as a person's decision and sleep never retired it.
  
  The answer was also kept as an unpromoted task note, although the decision
  entry already held it, so after the task was done the sleep pass offered it
  as a candidate until an agent promoted it into a duplicate, and sleep
  stayed due.
  
  The entry is now created under the record's lock after the status check
  passes, and removed if the record cannot be written; the answer note is
  recorded as promoted.
  
  * fix(ariadne): name a fix for the held task that ari next cannot continue
  
  For the task that this worktree holds, ari next read the contract and the
  stage without catching their errors. An unreadable contract, or a stage
  that a shortened pack no longer has, made ari next exit 1, although the
  same task without a pointer gave a fix action and the reference promises
  one next action.
  
  Both now give a fix action for the held task. The session-start test that
  used a missing stage to make the next action fail now uses a project pack
  that cannot be parsed.
  
  * fix(ariadne): re-run the contract's commands in ari verify
  
  ari verify re-ran the shell command stored in a record's evidence, not the
  check that the contract declares. It noticed the difference only after the
  command had run, so editing a record file was enough to make verify run any
  command, in the pre-push hook and in CI with --base, where no trust is
  asked for. The docs promise that verify runs the checks and invariants of
  the contract.
  
  verify now looks up the command that the contract declares under each
  recorded check or invariant name and runs that; a name the contract does
  not have is not run. The mismatch is still reported as a problem.
  
  * fix(ariadne): let ari's own writes during a review keep its verdict
  
  The review hashed the whole working tree before and after the reviewer ran,
  and so did the check around argus. The task records and .ari/knowledge/,
  which ari writes for ari note and similar commands, were part of that hash,
  although the diff given to the reviewer leaves them out. A note written
  while the reviewer ran failed a passing review, and inside ari done that
  became a recorded failed attempt.
  
  The before and after comparison, and the argus checks, now hash the tree
  without those paths. The full tree is still hashed for the snapshot commit
  that the reviewer's copy is made from.
  
  * fix(ariadne): replace an agent's placeholders in one pass
  
  agentArgv replaced {prompt} first and {model} second in the same argument,
  so every literal {model} inside the inserted prompt, from a diff, a
  contract or a context pack, became the model name, or vanished when no
  model was set. Reviewers and task agents saw text that differed from the
  repository.
  
  Both placeholders are now replaced in one pass over the configured
  argument, so the prompt reaches the agent as ari built it.
  
  * fix(ariadne): keep the review prompt within its budget for large changes
  
  Only the diff was fitted to the prompt's 120 KB. The list of changed files
  and the contract were not, so a change of a few thousand generated files
  produced a prompt far above the budget whose diff section read 'truncated
  after -198660 bytes'. The prompt is one argument, so above about 128 KiB on
  Linux and 1 MiB on macOS the reviewer could not start at all, and ari
  blamed the agent command.
  
  The contract and then the file list are now cut to leave at least 20 KB
  for the diff, the list says how many files it leaves out, and the diff's
  room is never negative.
  
  * fix(ariadne): trust exactly the commands that a person was shown
  
  ari approve --config and the prompt before ari run showed the commands,
  waited for an answer with no time limit, and then recorded the digest of
  the commands as they were at that moment, reading the project packs again
  from disk. A pack that changed while the person read the list, through a
  git pull or a branch switch in another terminal, was trusted unseen.
  
  grantTrust now takes the status that was shown, refuses with
  TrustedCommandsChanged when the digest no longer matches, and records the
  shown digest.
  
  * fix(ariadne): let the git hooks pass on a branch without .ari
  
  The managed pre-commit and pre-push hooks live in the common git
  directory, so they run on every branch and every linked worktree. On a
  branch from before ari was set up, ari scope --staged and ari verify
  failed with 'Ariadne is not initialised', which blocked every commit and
  push there, bisect steps included.
  
  Both now pass with no task to check when the checkout has no .ari/.
  
  * fix(ariadne): stop waiting for a reviewer's output a second after it exits
  
  After a review agent or argus exited, ari cleared the timer and waited for
  its stdout with no limit. A process that left the group with setsid and
  still held the pipe kept ari review, and the review gate inside ari done,
  waiting until that process ended; reaping the group cannot reach it, so
  timeoutSeconds did not bound the review.
  
  The capture now reads with a reader that ari cancels when the output has
  not ended within a second of the exit, as the check runner already does.
  
  * fix(ariadne): ask about a redirection that the shell hook cannot place
  
  Rule 3 of the before-shell hook asks when a command mentions .ari or a
  locked file and writes in a way that rule 2 did not resolve. A redirection
  of a literal command counted only when it named another descriptor, so
  after a change of directory that rule 2 does not follow (pushd, cd -,
  cd "$X", a subshell) a relative '>' to a task record or a locked file was
  allowed outright, while the same write through tee was asked about.
  
  A redirection whose file the step could not locate now counts as an
  unresolved write, so the mention check runs for it.
  
  * fix(ariadne): allow with a warning when a hook event other than a permission fails
  
  For the events that do not decide permissions, ari hook rethrew every
  error that was not an Exit, so a read-only journal made after-tool and
  stop exit 1 with a bare EACCES message. Worse, the stop hook wrote its
  marker before it appended to the journal: when the append failed, the
  block was never delivered, but the marker recorded the tree, so the next
  stop for it was allowed and the agent stopped with ungated changes.
  
  The stop hook now appends to the journal first and only warns when that
  fails, so the block is still delivered once, and any other failure of
  those events allows with a warning that names the event, with exit 0, as
  the reference says.
  
  * fix(ariadne): drop the receipts of files that lost ari's entries
  
  A bare ari uninstall planned an agent only when ari's entries were still in
  its file, so a receipt for a settings file that was deleted or cleaned by
  hand was never visited and never dropped, although the reference says it
  is. ari doctor then kept warning about it and suggested reinstalling the
  hooks, which would put ari back.
  
  The planner now also visits an agent that has a receipt for the file, so
  the removal drops it, and doctor's hint for such a receipt is the
  uninstall command that drops it.
  
  * fix(ariadne): report install rows when the configuration is invalid
  
  ari install read .ari/config.json while it looked at the repository, so an
  invalid configuration aborted the whole command, --dry-run and --check
  included, with an error document and no plan, even for targets that never
  read it, such as agent hooks. The reference promises that the failing row
  is failed and the rest pending in the normal report.
  
  Detection now treats an unreadable configuration as absent, and the
  configuration row validates the file it would write, so that row fails
  with the reason while hooks and git hooks still install.
  
  * fix(ariadne): count a journal once when it outlives its fold
  
  ari done and the sleep pass first write the folded statistics into the
  record and only then delete the journal. When the process stopped between
  the two, or a second sleep pass ran in the gap, the next pass found a done
  task with a journal and added its events again, committing doubled
  statistics to the tracked record.
  
  The fold now records foldedDigest, the first 48 bits of the SHA-256 of the
  events it folded, and a later fold skips the prefix of the journal that
  matches it, so folding the same journal twice changes nothing while
  events appended since are still counted.
  
  * fix(ariadne): write the sleep ledger entry before the change it records
  
  ari memory --sleep --apply created and archived knowledge files and marked
  notes promoted before it wrote its ledger entry, and the plain pass pruned
  journals and archived entries first too. An error after the first write,
  such as a task record that stayed locked, left files changed with no entry:
  the proposal could not be applied again because its entries were archived,
  and --undo reversed the previous entry instead.
  
  Both now plan in memory, write the entry with the hashes the files will
  have, and only then change them. When they stop half way the command fails
  with SleepInterrupted and names the entry, and --undo reverses exactly what
  was changed, leaving files it had not reached yet alone.
  
  * docs(ariadne): list the task claim lock among the state files
  
  The state table named the per-task record locks and the sleep and snapshot
  locks, but not the lock in the common git directory that task starts now
  take, so a person who finds it there can tell what it is.
  
  * test(ariadne): name the current commands in three test titles
  
  The titles still said ari amend, ari sleep and ari init, which the command
  surface retired, so a failure would point a reader at commands that no
  longer exist. The assertions already used the new forms.
  
  * refactor(ariadne): drop the descriptor helper that the shell hook no longer uses
  
  The rule for a redirection to another descriptor now lives in targets(),
  which marks the step's output hidden, so namesOtherDescriptor had no
  caller left.
  
  * fix(ariadne): say that the prompt was too large when an agent cannot take it
  
  A prompt passed as one argument above the operating system's limit made
  the spawn fail with E2BIG, which ari reported as AgentStartFailed with a
  hint to fix the agent's command and PATH. It now fails with
  PromptTooLarge and a hint to shorten the contract or the context pack.
  
  * fix(ariadne): fail only the routing row when the configuration defining its agent is invalid
  
  An invalid .ari/config.json is treated as absent while install looks at
  the repository, so an agent that only that file defines looked unknown
  and --task-agent or --review-agent stopped install with a usage error and
  no plan. The planner now skips the check of configured agents when the
  file exists but cannot be read, so the routing row fails with the file's
  reason and the other rows are reported as the reference describes.
  
  * fix(ariadne): keep a sleep apply's ids its own and offer undo only when it helps
  
  A sleep apply chose its new entry ids when it planned and wrote them with
  an exclusive create after the ledger entry. ari note --global and the
  decision of an answer pick ids without the sleep lock, so one could take
  a planned id in between: the apply stopped half way and its undo refused,
  because the ledger named a file that sleep never wrote. Notes, answers and
  an apply now choose ids and write the entry files under one lock, the
  innermost that ari takes.
  
  A pass that archived nothing but stopped while pruning a journal told the
  person to run --undo, which refuses an entry that changed no knowledge. The
  hint now says to run the command again.
  
  * chore(ariadne): describe the confirmed defect fixes in a release stone
  
  The fixes change what people see: ari run can end waiting, verify runs
  only the contract's commands, the git hooks pass without .ari/, and there
  are new failure tags. None of the pending ariadne stones described them,
  so the changelog would have left them out.
  
  * test(hydra): wait for the root menu before the second Escape
  
  The interactive menu test slept a fixed 100 ms between the two Escapes,
  hoping the root menu was listening again. On a slow machine both bytes
  could arrive together and the test hung until the file timeout, leaving
  the child and its terminal open. Wait for the root prompt to render again
  and always kill the child and close the terminal.
  
  * test(hydra): prove concurrent doctor lookups by order, not elapsed time
  
  The test passed only if Bun startup, config load and three two-second
  lookups finished within 4.5 s, a wall-clock budget that can flake on a
  loaded runner. Each lookup shim now waits until every distinct host has
  started, and the test asserts that all lookups start before any ends,
  which a sequential doctor can never produce.
  
  * docs(hydra): note that cleanup --registrations --dry-run --yes is a dry run
  
  The old reconcile --dry-run --yes exited 2, while cleanup lets --dry-run
  win. The upgrade guide did not say so, and no test pinned that the
  combined flags delete nothing.
  
  * fix(argus): name the question, field and file in question validation errors
  
  Config settings already prefixed their errors with the field name, and
  the loader's hint promised a field named below, but question fields gave
  only a bare cause such as "Expected true or false". Each question field
  is now labelled, each config question carries its group and index, and
  config question --file names the file it read.
  
  * fix(argus): print a runnable report show line after --include-verified
  
  report create --include-verified appended --include-verified to every
  suggested command, including report show, which takes only --config and
  --snapshot, so the printed command failed with exit 2. The show line now
  carries the snapshot flags alone, and the handoff test runs it.
  
  * fix(argus): return the verdict template path from report export --html --json
  
  report export --html saves the verdict template for every check but
  reported its path only on stderr, so a script driving the viewer and
  then report verify had to scrape stderr. The JSON result now carries it
  as verdictFile, as report create --json does, and JSON mode no longer
  writes the path to stderr.
  
  * refactor(argus): name the state layout once and read it from the help state
  
  help/state.ts repeated the file and directory names that the evaluation,
  snapshot and run report stores own, so a layout change in one store
  would leave the --help suggestions silently stale. The stores and
  constants now export those names, and every reader uses them.
  
  * test(sisyphus): block the dry run that must still report changelogs
  
  "a blocked dry run still reports the changelog entries" never checked
  that the run was blocked, and it was not: the npm release in that
  fixture passed every check and was planned. An existing release tag now
  blocks it, and the test asserts the blocked status and exit code 1.
  
  * chore(hydra): note the cleanup dry run with --yes in the release stone
  
  A script that relied on reconcile --dry-run --yes exiting 2 now sees a dry run that exits 0, so the release notes say so.
  
  * test(ariadne): commit the linked-worktree fixture without running the installed git hooks
  
  The pre-commit hook that ari install writes fails when ari is not on PATH, as on CI, so the fixture's setup commit skips the hooks it is not testing.
  </details>

## 🐛 0.5.6 (2026-12-05)

### 🪨 Bug fixes

- [`ebc03e1`](https://github.com/r5n-labs/clis/commit/ebc03e1) fix: repair what the first Linux test run found (#149)
  <details>
  <summary>Details</summary>

  Run the test suite on Linux in CI and fix what it found.
  
  - core: finish an interactive menu cleanly when its terminal goes away.
  - ariadne: allow a hooked command to write to its own output streams.
  - hydra: report toolchain findings in the same order on every file system.
  
  The other failures were test assumptions. The launcher check gains one more Bun release and a behavioural test.
  </details>

## 🐛 0.5.5 (2026-12-05)

### 🪨 Build

- [`a531269`](https://github.com/r5n-labs/clis/commit/a531269) build(tools): update the launcher line of every CLI (#150)
  <details>
  <summary>Details</summary>

  Every published CLI starts through the same launcher line. It already names the Bun config file; name the environment file the same way, check the built launchers on Linux and state the oldest Bun release argus runs on.
  </details>

## 🐛 0.5.4 (2026-12-05)

### 🪨 Refactoring

- [`ff78dbc`](https://github.com/r5n-labs/clis/commit/ff78dbc) refactor(core): shrink core, atlas and tools (#138)
  <details>
  <summary>Details</summary>

  * test(core): pin the basic colour fallback on a terminal Bun cannot colour
  
  Bun.color returns an empty string for the ansi format when TERM is unset or
  dumb and FORCE_COLOR is absent, and core then uses its own sixteen-colour
  table. Nothing exercised that path, so shrinking the colour module could have
  changed the codes unnoticed. Run the help in a pseudo terminal with TERM=dumb
  and assert the basic codes.
  
  * refactor(core): shrink the colour module to the keys the CLIs use
  
  The module generated bright and background variants for nine colours through
  three reduce builders, a bright-colour map and a validity check on Bun's own
  named-colour output. The repository only uses eight foregrounds, five
  decorations and bgCyan, and type checking shows no other key is read. Keep
  Bun.color first so truecolour terminals still get their own codes, with one
  sixteen-colour table for terminals Bun cannot colour; the output of every
  remaining key is unchanged in every environment checked.
  
  * refactor(atlas): decode dotenv escapes with replace calls
  
  Two character loops and a one-case lookup function decoded double-quoted
  escapes and the escaped dollar. A single replace with one escape table does
  the same: a backslash pair is consumed left to right, an unknown escape and a
  trailing backslash stay literal. Parsing 3.3 million generated values through
  parseDotenv gave identical results before and after.
  
  * refactor(tools): prepare one package per prepare-publish run
  
  Every package script passes a single '.', yet the script looped over any
  number of packages with a memoised catalogue read, an error accumulator and a
  combined report. Prepare the one package directly and print the same lines
  for the supported case. A second package argument is now rejected, so nothing
  that used to be prepared can silently be skipped.
  
  * refactor(tools): share one path containment predicate
  
  Five checks in the package and npm pack scripts each spelled the same
  three-way test for a path that leaves its base directory over three to six
  lines, and sisyphus kept a sixth copy as an export. Move the predicate to
  tools/scripts/path-escape.ts, use it at every site and re-export it from
  ReleaseSource so the sisyphus importers do not change. A table test pins the
  parent, parent-prefixed, absolute and look-alike cases.
  
  * refactor(core): build config errors in one helper
  
  The unreadable, save and load failures each constructed an Exit with the same
  tag, default exit code and cause option. One helper takes the message, hint
  and cause; messages, hints, tags and causes are unchanged. The two reads that
  merge the file over the defaults stay separate: load applies parse to a file
  it found but not to the defaults of a missing file, so sharing them would
  change what a strict config reports.
  
  * test(tools): pin that the builder bundles installed dependencies
  
  CLIs must ship as one file with no runtime dependencies, which the builder
  only guarantees when it is told to bundle packages. Build a fixture that
  imports an installed package and assert its code is in the output, so moving
  that choice into the builder's defaults cannot silently drop it.
  
  * refactor(tools): bundle packages by default and take numeric size budgets
  
  Every CLI build script passed packages: "bundle", so the builder defaults to
  it and the five scripts drop the line; the pinned fixture build keeps the
  default honest. The named size presets were used once, by atlas, which now
  declares its 100 KB limit as a constant like the other four. Remove the
  never-passed name option and the explanatory comment. The non-CLI build mode
  stays: the builder tests and other monorepos build without a banner.
  
  * test(tools): share the submodule and paused-preparation setups
  
  Two gitlink tests each built a dependency repository and added it as a
  submodule, and two interruption tests each created a marker directory, spawned
  the same preparation script and polled for the marker. Extract addSubmodule,
  preparationScript and startPausedPreparation; assertions and test names are
  unchanged, and breaking the interrupt restore or the gitlink check still fails
  the same tests.
  
  * test(atlas): build the unused CLI state config inside testContext
  
  No atlas command reads ctx.config, and ConfigManager does no I/O until first
  use, so each test passed a config that nothing touched. Let testContext supply
  an inert one and drop the stateConfig helper with its five call sites.
  
  * refactor(core): open the state config of a CLI that declares none
  
  Atlas, ariadne and argus each built a ConfigManager for a cli-state.json that
  no command reads or writes, and argus exposed its path as a test seam. Make
  config optional in defineCli when the configuration type is empty and open
  ~/.<bin>/cli-state.json lazily, as those three did; a configuration type with
  required keys still demands one at compile time. Delete the three
  constructions, the CLI_STATE_FILE constant and the argus statePath parameter.
  
  * refactor(core): share the command field list between the command types
  
  CommandShape and Command repeated nine identical readonly fields. Declare them
  once and add only what differs: the recursive subcommands element type and the
  run signature. The types are structural, so nothing changes for callers; the
  whole repository still type checks.
  
  * refactor(tools): remove the unused monorepo scaffolder
  
  Nothing in this repository calls setup-monorepo; only its own test ran
  it. Dropping the script, its package entry and its documentation removes
  about 380 lines that had to be kept in step with the tooling it copied.
  
  * fix(core): reject malformed colour codes from older Bun again
  
  Bun 1.3 writes the colour index of its sixteen-colour codes as a raw
  byte, which can be a tab or a line feed. The check that fell back to the
  basic code was dropped as dead because Bun 1.4.5 writes digits, but no
  published CLI declares a Bun floor, so older runtimes still run this.
  </details>

### 🪨 Tests

- [`0db36c6`](https://github.com/r5n-labs/clis/commit/0db36c6) test(tools): stop tests from reaching network git remotes (#137)
  <details>
  <summary>Details</summary>

  A release test that loses its working directory runs git, including a
  push, in the real repository. The preload now lets git use local paths
  only, and the two fixtures with a stand-in ssh open that transport in
  their own repository.
  </details>

## 🐛 0.5.3 (2026-12-03)

### 🪨 Refactoring

- [`de55a5b`](https://github.com/r5n-labs/clis/commit/de55a5b) refactor(tools): remove the unused builder README badge and entrypoint derivation (#131)
  <details>
  <summary>Details</summary>

  bunPackageBuilder carried two features that no caller reaches. All five
  package build scripts pass explicit entrypoints and none passes
  updateReadme, so the README size badge writer and the fallback that
  derived entrypoints from package.json (types for CLIs, exports[].bun
  otherwise) never ran, and no README in the repository holds a size badge
  for it to rewrite.
  
  entrypoints is now a required option, so a caller that forgets it fails at
  type check instead of falling into a guess. An empty list still stops the
  build with "No entrypoints provided for build". The unused imports and the
  manifest fields only the fallback read are gone, the badge test is deleted
  with the feature, and the tools guide and README no longer describe either
  option. All five CLI bundles build byte for byte as before.
  </details>

## 🐛 0.5.2 (2026-12-03)

### 🪨 Refactoring

- [`d7f973b`](https://github.com/r5n-labs/clis/commit/d7f973b) refactor(atlas): share test scaffolding and the core error helpers (#126)
  <details>
  <summary>Details</summary>

  * refactor(atlas): use the error code helpers from cli-core
  
  Atlas kept its own errorCode and hasErrorCode although cli-core now
  exports both. Every caller passes a Node.js or Bun system error, whose
  string code the core helper reads the same way, so the local copies
  only duplicated it.
  
  * refactor(atlas): stop exporting types that only their own module uses
  
  ExportReport, DiscoveredConfig, the three profile report types and the
  test helper's CliResult and SpawnOptions are named nowhere outside the
  file that declares them. Keeping them private narrows the module surface
  and removes false unused-export reports.
  
  * test(atlas): share fixture plumbing through one helper module
  
  The service tests kept private copies of writeJson and writeText and four
  versions of "run this and return what it threw", and every test rebuilt
  the same home and project paths and the same export config by hand. They
  now use the atlas test helper, which gains a synchronous twin of caught,
  and the cli-core test support for spawning, polling and temporary
  directories.
  
  The discovery tests check the thrown type with toBeInstanceOf(Exit),
  which their private captureExit used to enforce. config.test.ts and
  config-validation.test.ts keep their unresolved temporary roots: on macOS
  those paths run through the /var symlink, so the resolved directories of
  tempDirectoryFactory would stop them from showing that reported paths are
  not canonicalised.
  
  * test(atlas): merge the export permission and chmod failure pairs
  
  The no-force and force exports under a restrictive umask differed only in
  the force flag, and only the force test checked the written content. One
  table over both flags now checks content and mode for each. The two
  chmod failure tests built the same FileHandle prototype spy; a local
  failChmod does it once and hands back the restore. Both permission rows
  and both chmod tests still fail when writePrivateFile stops setting the
  mode.
  
  * test(tools): share the fake registry, fixture repository and process capture
  
  publish-package and publish-artifact each built the same fake npm
  registry, the five-line git init and commit sequence was written out
  four times, and six tests spelled out the same spawn and capture. They
  now come from tools/scripts/test-support.ts. Tools cannot import the
  cli-core test support because cli-core depends on tools, so this module
  keeps a small local copy.
  
  Both registry users now get the stricter environment publish-artifact
  already had (NPM_CONFIG_FORCE=false, inherited NPM_CONFIG_TAG removed);
  both only pin npm defaults, so no assertion depends on the change.
  </details>
- [`a6252ee`](https://github.com/r5n-labs/clis/commit/a6252ee) refactor(core): share error helpers and add a test-support subpath (#121)
  <details>
  <summary>Details</summary>

  Eleven package-local copies of `error instanceof Error ? error.message : ...`
  and six private `errorCode` variants with three different meanings exist across
  the CLIs, and the tests of every package rebuild the same process, git,
  temporary-directory and polling scaffolding (about 70 spawn sites and 80
  temporary-directory sites).
  
  `errorMessage`, `errorCode` and `hasErrorCode` become one documented contract
  in `@r5n/cli-core`: a code is returned only when it is a string, so a `null`
  or a non-error no longer throws behind a cast.
  
  `@r5n/cli-core/testing` carries `runProcess`, `runProcessSync`, `git`,
  `gitSync`, `initRepository`, `tempDirectoryFactory` and `until`. It lives
  outside `src`, is not exported by the package index, and a Biome rule rejects
  importing it from anything but tests, so no bundle can ship it.
  `tempDirectoryFactory` is deliberately not named `use*`, which Biome reads as
  a React hook.
  </details>
- [`0622664`](https://github.com/r5n-labs/clis/commit/0622664) refactor(tools): share the npm pack code with sisyphus (#122)
  <details>
  <summary>Details</summary>

  The publish script and the Sisyphus release each carried their own copy
  of the release-critical artifact code: running `npm pack --json`,
  checking the returned identity, keeping the tarball inside the
  destination directory, reading `package/package.json` back out of the
  tar archive and comparing it with the prepared manifest. Two copies of
  the code that guards what reaches npm can drift apart unnoticed.
  
  Move one copy into `tools/scripts/npm-pack-artifact.ts`, which uses plain
  errors and does not import `@r5n/cli-core`, and import it from both
  `package-artifact.ts` and Sisyphus's `npm-pack.ts`. Sisyphus already
  depends on `@r5n/tools/scripts`, so no dependency edge is added. Every
  check and error message is unchanged. Sisyphus keeps its own
  `canonicalizeJson` for plan hashing; the manifest comparison now uses
  the tools one on both sides.
  </details>

### 🪨 CI

- [`4e460af`](https://github.com/r5n-labs/clis/commit/4e460af) ci: repeat a dependency install that hangs (#118)
  <details>
  <summary>Details</summary>

  bun install 1.4.5 hung twice on 2026-12-03, in two of about thirty jobs: it
  printed "Resolved, downloaded and extracted [1]" and then nothing until the
  five-minute limit ended it. The install step retried only on an error, so a
  timeout failed the job before any test ran, and the cause stayed unfound.
  
  The step now retries on a timeout as well and gives one attempt two minutes.
  A normal install takes seconds, so a hung attempt costs two minutes, not
  five, and the next attempt runs on a fresh process.
  </details>
- [`9b0b0c1`](https://github.com/r5n-labs/clis/commit/9b0b0c1) ci: release on a push to develop so that the release environment can match its branch (#117)
  <details>
  <summary>Details</summary>

  The release job ran on pull_request: closed, where GITHUB_REF is
  refs/pull/<n>/merge. The release environment accepts only develop, so the
  first release after the environment was added was rejected before it started
  (nothing was published). Allowing refs/pull/*/merge would have let any pull
  request bring its own workflow file to the environment, leaving the reviewer
  as the only gate.
  
  The workflow now runs on a push to develop and its job only when the head
  commit starts with chore(release):, the same test that release-pr.yml uses to
  skip its own commits. The run has refs/heads/develop and the workflow file
  comes from the protected branch. Pushes that are not releases get a queue of
  their own, so they cannot displace a release that waits for approval, and a
  re-run no longer depends on a pull request.
  </details>

## 🐛 0.5.1 (2026-12-03)

### 🪨 Bug fixes

- [`833506c`](https://github.com/r5n-labs/clis/commit/833506c) fix(hydra): declare the repository that npm provenance checks (#115)
  <details>
  <summary>Details</summary>

  Hydra was the only published package whose manifest had no repository field.
  npm compares that field with the source repository of a provenance statement,
  so enabling provenance would have failed the hydra publish while the other
  four passed.
  
  A test now requires every published package to name this repository.
  </details>

### 🪨 CI

- [`6ea73dc`](https://github.com/r5n-labs/clis/commit/6ea73dc) ci: install Bun through the pinned setup-bun action (#114)
  <details>
  <summary>Details</summary>

  The setup action ran the installer that bun.sh serves at job time, so a change
  to that script reached every job, including the release job that holds the
  OIDC credentials. oven-sh/setup-bun is pinned to a commit, downloads the
  requested release and, with no-cache, never restores an executable that an
  earlier run saved.
  
  The release archive still comes from GitHub without a checksum check, as it
  did with the installer. Two tests fail on a downloaded installer or on a step
  that does not use the pinned action.
  </details>
- [`7b86df6`](https://github.com/r5n-labs/clis/commit/7b86df6) ci: pin every action to a commit, run the release in an environment and drop the manual release (#113)
  <details>
  <summary>Details</summary>

  npm trusted publishing checks the repository and the workflow file name,
  and the environment only when the publisher names one. It never checks the
  branch, so anyone who can run release.yml from any ref could publish. This
  makes the workflow ready for the rules that close that, which live in the
  repository and npm settings:
  
  - The release job runs in the "release" environment, so required reviewers
    and a deployment branch rule can be attached to it, and the OIDC token
    carries the environment for the npm publisher to require.
  - release.yml no longer has workflow_dispatch, so a release cannot be
    started by hand. A failed publish is recovered by re-running the run.
  - checkout, upload-artifact and download-artifact are pinned to the commits
    of v7.0.1, v7.0.2 and v8.0.2, which the moving major tags point at today,
    so the code that runs does not change. A test fails on any action that is
    not pinned to a full SHA, and Dependabot keeps the pins current.
  
  The guide lists the settings that remain.
  </details>
- [`2b1f02f`](https://github.com/r5n-labs/clis/commit/2b1f02f) ci: keep the release ledger as a run artifact instead of a cache (#109)
  <details>
  <summary>Details</summary>

  Every release starts as a pull_request closed run, and GitHub gives such a
  run a read-only cache scope: the "Save release state" step was denied with
  "cache write denied: token has no writable scopes". A publish that failed
  halfway therefore left no ledger for roll --resume, and the documented
  recovery, Re-run failed jobs, started from nothing.
  
  Artifacts have no such scope. The job now uploads the ledger as the
  sisyphus-release-state artifact, including hidden files because it lives
  under .git, and replaces it on every attempt. Attempts after the first ask
  for the artifacts of the same run and download the one that they find; a
  failure to list them stops the job instead of resuming from nothing.
  
  The ledger is no longer restored across runs. A restored ledger names the
  commit that roll --resume checks out and publishes, and an artifact that a
  later run could take from any other run of the repository could be written
  by any workflow with write access. Caches were kept apart by their ref
  scope; artifacts of the run itself are not.
  
  The GitHub template keeps the cache: download-artifact and upload-artifact
  v4 and later do not support GitHub Enterprise Server, which the template
  supports. Its tests now name the actions of each workflow separately and
  cover the new step with a stubbed gh, including the failure to list.
  </details>

## ✨ 0.5.0 (2026-12-01)

### 🪨 Features

- [`0c698fe`](https://github.com/r5n-labs/clis/commit/0c698fe) feat(sisyphus): describe every release and publish it through a reviewed pull request (#91)
  <details>
  <summary>Details</summary>

  * feat(sisyphus): describe every release in its commit and pull request
  
  The release commit subject joined the stone titles, so a release of seven
  packages read "Breaking changes; Breaking changes; Features; Bug fixes;
  Tests" and said nothing about what shipped.
  
  The subject template gains {versions} (name@version for up to three
  packages, public ones and the largest bumps first, then "+N more") and
  that is now the default. The body keeps the package list that release
  detection relies on and adds the changes grouped under the changelog
  headings, breaking changes first. A new release summary module builds the
  digest once, so the roll commit, the release PR title and commit, and the
  PR body cannot drift apart.
  
  The release PR body now opens with a plan table (old and new version,
  bump and why each package is released), then the changes by group with
  the BREAKING CHANGE notes, what the merge will do, and the stones. The
  branch commit carries the PR title and the same body, because GitHub
  squashes a single-commit PR under that commit's message.
  
  Release commits with the longer body are still skipped by
  version --from-commits, as are the old ones.
  
  * ci: release through a reviewable pull request
  
  Releases ran on every push to develop and bumped, tagged and published in
  one step, so nobody could see what a release contained before it shipped.
  
  release-pr.yml now keeps one release PR up to date from the conventional
  commits on develop. Its diff holds every version bump, changelog and
  archived stone, and its body holds the plan table and the changes by
  group. Merging it runs release.yml, which stays under its file name
  because npm trusted publishing is configured per workflow file. The job
  builds, lints and tests the merge commit, then publishes with
  roll --publish-only, which tags that commit and adds nothing to develop.
  
  The ledger cache is now keyed by the base branch because a merge_ref
  differs for every pull request. The release commit template changes to
  chore(release): {versions}; the old release(🎉): subject stays in the skip
  patterns so that the last release commit is not analysed again.
  
  * build(sisyphus): raise the size budget for the release summary
  
  The release summary module adds about a kilobyte to the single-file CLI,
  which was already at its budget, so the build failed in CI.
  </details>

## ✨ 0.4.0 (2026-12-01)

### 🪨 Breaking changes

- [`4fb7a03`](https://github.com/r5n-labs/clis/commit/4fb7a03) feat!: move every CLI to cli-core v1 (#78)
  <details>
  <summary>Details</summary>

  * build(tools): harden CLI builds, publishing and CI
  
  Built CLIs now start with `bun --no-env-file --config=/dev/null`, so a
  caller's .env files and a bunfig.toml preload in the current directory
  no longer run inside the tools. The builder measures --version startup
  time and peak RSS and fails a build that exceeds the package's budget.
  
  Publishing hashes tracked files in one batched git call that handles
  quoted paths, and an interrupt no longer lets the prepare step rewrite
  the restored manifest.
  
  CI tests a pull request's own head commit, including forks, and cancels
  superseded runs. The release workflow lints and tests before rolling and
  restores an unfinished release ledger on a later run of the same branch.
  
  * build(deps): update dependencies and declare them in a root catalog
  
  Every external package is now declared once, at an exact version, in
  the root workspaces catalog and referenced as `catalog:`, so workspaces
  cannot drift apart. Publishing already resolves `catalog:` to the
  catalogue version.
  
  Biome moves to 2.6.9, @clack/prompts to 1.9.0, @types/bun to 1.4.5,
  lefthook to 2.2.4, React to 19.3.1, web-tree-sitter to 0.27.2,
  tree-sitter-wasm to 2.0.4 and gettext-parser to 10.0.0. gettext-parser
  10 rejects unterminated strings itself, so its patch keeps only the
  Object.hasOwn guard for message IDs such as "constructor". Biome's new
  test-style rule keeps `test`, and two rules that only flagged deliberate
  table-driven tests and unrelated CSS selectors are off.
  
  The root scripts gain `ari` and `ari:dbg`, and `atlas` runs without
  loading the checkout's .env, as the installed binary does.
  
  * feat(core)!: replace the class API with defineCli and defineCommand
  
  Commands are plain values built by a per-CLI factory, so help, menus and
  a machine-readable self-description (`--help --json`) all come from one
  definition, and agents can discover every command without parsing text.
  
  `--json`/`-j` is global: stdout carries exactly one document, either the
  command's result or `{ error: { _tag, message, hint, exitCode, causes } }`,
  while logs, spinners, console output and stray writes go to stderr. A
  reader that closes the pipe early ends output quietly instead of
  crashing on EPIPE.
  
  Parsing is strict: unknown options, surplus positionals, repeated
  options, missing or malformed values and global-only flags combined with
  a command are usage errors with exit code 2. `passthrough` hands
  everything after the first operand to the command verbatim. Prompts
  refuse to wait without a terminal, `canPrompt()` exposes that check, and
  `cli.run()` never exits so tests can call it in process.
  
  ConfigManager reads its file lazily, changes only the key being set or
  deleted, and reports unreadable files as a tagged ConfigError.
  
  BREAKING CHANGE: AbstractCLI, AbstractCommand, CommandRouter and
  HelpFormatter are removed; per-command json options and -j/-h aliases are
  rejected at definition time.
  
  * feat(sisyphus)!: move to cli-core v1 and harden the release path
  
  Every command is now a defineCommand value with JSON output through the
  framework, so `sis <command> --json` always writes one document and
  usage errors exit 2. `sis roll --json` keeps the report shape the release
  workflow reads, written before any failure is raised.
  
  A broken or wrongly typed .sisyphus/config.json now stops the command
  with the file and key instead of silently falling back to defaults.
  `sis check` reports whether the pending stones form a releasable
  release, `sis pr --json` reports created, skipped, dry-run or declined
  with a reason code, and the generated CI templates branch on that status
  and pin the CLI version that generated them.
  
  release-pr builds from the base branch's config, records the cut commit
  as lastStone, stages relocated sisyphusDir and stonesPath, validates
  generated stones before writing them and restores the original branch
  on failure without cleaning untracked files. The release path fixes
  cover the ledger, resume and provider failures, registry prechecks,
  nested workspaces and provider errors that now carry their context.
  
  BREAKING CHANGE: per-command --json/-j options are replaced by the global
  flag; `init --default` loses -d and requires --force; `stone merge
  --delete` loses -d; setting flags on an existing config require --force.
  
  * feat(atlas)!: move to cli-core v1 and refuse untrusted configs
  
  init, export and profiles write one JSON document with --json, including
  failures, and usage errors exit 2. `atlas run` uses the framework's
  passthrough, so every token after the child command reaches the child
  unchanged, and it returns the child's code, 128 plus the signal, or
  127/126 when the command cannot run. Ctrl-C reaches the child once and
  other signals are forwarded.
  
  A discovered project config owned by another user or writable by
  everyone is refused unless its directory is listed in
  ATLAS_TRUSTED_DIRS. Secret or env-file values containing a NUL byte are
  rejected without being printed, and `KEY= # comment` reads as empty.
  
  BREAKING CHANGE: `profiles list --json` and `profiles show --json`
  return objects with layer and source details instead of bare values;
  JSON errors go to stdout as error documents.
  
  * feat(argus)!: move to cli-core v1, start faster and lock runs safely
  
  The single-file build embeds grammar WASM compressed with zstd and loads
  parsers lazily, cutting the bundle from 5.7 MB to 1.6 MB, peak startup
  RSS from 78 to 33 MB and --version from 47 to about 24 ms.
  
  The global --json flag covers init, check, run, verify, config show and
  the report retrieval commands; JSON output is a compact index without
  inline sources, and usage errors exit 2. run.lock is released on Ctrl-C
  and signals, a stale lock is taken over by exactly one process, and
  readers no longer race a running evaluation. Change reviews tolerate a
  baseline file with invalid syntax, unreadable paths produce a clear
  error, HTML reports are no longer world-readable, provider errors keep
  their detail and Retry-After is capped.
  
  BREAKING CHANGE: `report create --html` requires a path; use `argus report
  html` for the default location. The extra-argument positional is gone,
  so surplus arguments are usage errors.
  
  * feat(hydra)!: move Hydra 1.0 to cli-core v1 and make runner lifecycle safe
  
  Every Hydra 1.0 command, including the 0.x commands under `hydra
  legacy`, is now a defineCommand value built by createHydraCli, so
  parsing is strict, usage errors exit 2 and JSON output follows the
  framework contract. Startup failures render through renderFailure and
  honour --json.
  
  The 0.x audit fixes are carried into the legacy commands and providers:
  - runners start with an allowlisted environment, and a stale .pid needs
    start-time proof;
  - remove needs --yes off a terminal and gains --dry-run; update skips
    busy and unregistered runners; halt waits for the listener and worker;
  - registration and download failures name the runner, URL and output
    tail with tokens redacted;
  - doctor exits 1 on a failing check and looks each host up once;
  - recorded directories are guarded, cleanup --shared scans profile
    directories, and runner records are written under a lock.
  
  BREAKING CHANGE: usage errors, including a relative --home or
  HYDRA_HOME and prompts without a terminal, exit 2 instead of 1. `--json`
  is global: `host status` and `net verify` lose their own -j/--json, and
  --json on a command without JSON output exits 2. `legacy remove` needs
  --yes when it cannot prompt.
  
  * test(core): route help before a nested command that has operands
  
  Hydra relies on 'hydra --help pool add <name>' printing the command's help; keep that, and the same with a delimiter, pinned in the routing table.
  </details>

### 🪨 Features

- [`bf96b1d`](https://github.com/r5n-labs/clis/commit/bf96b1d) feat(ariadne): task contracts, gates and memory for coding agents (#79)
  <details>
  <summary>Details</summary>

  * feat(ariadne): add task contracts, gates and memory for coding agents
  
  Agents drift from what was agreed because nothing outside the model
  checks the work. Ariadne turns a task into a contract in
  .ari/tasks/<id>.md (scope, locked files, acceptance criteria mapped to
  checks, invariants and an attempt budget) and lets only the CLI decide
  whether a stage passes: it runs the checks itself and records evidence
  in a record agents never edit.
  
  Packs give the stages for basic, SDLC, TDD, bugfix, spec-driven,
  refactor and spike work. Memory stays small without a daemon or
  database: a journal per worktree, task notes and knowledge entries that
  `ari sleep` deduplicates, decays and keeps within budget, with `ari
  context` building a deterministic, budgeted context pack. `ari init`
  writes an agent-neutral loop into AGENTS.md, hook adapters enforce scope
  and locks for Claude Code, Codex CLI and Gemini CLI, and git hooks check
  scope before commits and replay gates before pushes.
  
  The package stays private until its first release.
  
  * docs: describe cli-core v1, the catalog and Ariadne
  
  AGENTS.md now documents the defineCommand pattern, strict parsing, the
  JSON output contract and exit codes, the root dependency catalog,
  Ariadne's layout, and how a new package gets its first release before
  trusted publishing can take over. The root README lists Ariadne and the
  shared --json and --help --json behaviour.
  
  * build(ariadne): publish the package to npm
  
  Ariadne is ready for outside testing, so it is no longer private. The
  READMEs install it from npm and keep the from-source route for
  unreleased changes.
  
  Trusted publishing cannot create a package, so the first version must be
  published by hand through package:publish and its trusted publisher
  configured before the next roll; AGENTS.md records that step.
  </details>

### 🪨 Bug fixes

- [`6794e41`](https://github.com/r5n-labs/clis/commit/6794e41) fix(ci): keep the release job's OIDC credentials out of the tests (#90)
  <details>
  <summary>Details</summary>

  The release job has id-token: write, so npm asked GitHub for a token in
  every publish test and 12 tests that check exact registry requests
  failed before the roll. Ordinary CI has no such permission and stayed
  green. The test setup now removes the variables, so the suite behaves
  the same everywhere.
  </details>
- [`e436b2d`](https://github.com/r5n-labs/clis/commit/e436b2d) fix(tools): measure startup again before a budget fails (#89)
  <details>
  <summary>Details</summary>

  A build fails when its CLI starts slower than the budget, but the five
  samples run within half a second while other packages build beside it.
  On a busy CI runner that failed @r5n/ariadne at 69.7 ms against 60 ms.
  The builder now samples again after a pause while the best time is over
  the budget, so short load passes and a slow CLI still fails.
  </details>

## 🐛 0.3.1 (2026-10-05)

### 🪨 Refactoring

- [`2ee0768`](https://github.com/r5n-labs/clis/commit/2ee0768) refactor(tools,sisyphus): share one publish manifest implementation
  <details>
  <summary>Details</summary>

  Sisyphus and the tools publish scripts kept identical copies of the workspace
  and catalogue resolution, which had started to drift. Keep one implementation
  in tools that raises a typed PublishManifestError with a hint, let Sisyphus
  convert it to Exit at its boundary, and test every contract once through the
  public entry points. prepare-publish now prints the hint for each failure and
  preserves the manifest indentation.
  </details>

### 🪨 Tests

- [`e671f21`](https://github.com/r5n-labs/clis/commit/e671f21) test(tools): drop an ignored-input case covered by stronger tests
  <details>
  <summary>Details</summary>

  The removed case cannot fail without the build-output or submodule cases
  failing as well.
  </details>

### 🪨 CI

- [`9f3c0a6`](https://github.com/r5n-labs/clis/commit/9f3c0a6) ci: persist the release ledger across release re-runs
  <details>
  <summary>Details</summary>

  The self-hosted fleet runs a re-run on any runner instance, so the ledger of a
  failed release was missing and the job started a new release. Reset local
  release state, restore the run's cached ledger and save it after the roll so
  re-running failed jobs resumes the same release.
  </details>

## ✨ 0.3.0 (2026-10-03)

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

## 🐛 0.2.2 (2026-09-16)

### 🪨 Bug fixes

- [`eafb119`](https://github.com/r5n-labs/clis/commit/eafb119) fix(sisyphus): preserve release plans and reconcile interrupted publication
  <details>
  <summary>Details</summary>

  Keep prerelease graduation and dependency ordering consistent across previews, release PRs and archived plans. Reject invalid stones, tags, commit baselines and foreign PR URLs before they can produce incomplete releases. Recover interrupted pushes without overwriting divergent refs, validate immutable publication settings before external actions, and preserve local work during CI release preparation.
  </details>
- [`cb068b9`](https://github.com/r5n-labs/clis/commit/cb068b9) fix(tools): preserve setup state and immutable publication settings
  <details>
  <summary>Details</summary>

  Keep frozen lockfiles during retries, install setup dependencies before hooks run, and preserve existing workspace catalogues and scripts. Honour access and prerelease channels from packed manifests, keep dry runs offline, and make builder and packing failures deterministic and recoverable. Resume saved releases even after their pending stones have been archived.
  </details>
- [`2f45243`](https://github.com/r5n-labs/clis/commit/2f45243) fix(sisyphus): read the npm 12 pack and view document shapes
  <details>
  <summary>Details</summary>

  npm 12 changed `npm pack --json` from an array to an object keyed by
  package name, and `npm view <name@version> --json` from a single object
  to a one-element array. Both parsers assumed the npm 11 shape, so every
  pack guard and the started-publish reconciliation failed outright on a
  machine with npm 12, and the packed 16 MB zero-filled fixture tripped
  npm 12's tar decompression-ratio guard.
  
  Normalise both documents through a shared parser that accepts either
  shape, unwrap a single-element view result, and fill the pack-delay
  fixture with random bytes so it still packs slowly without looking like
  a decompression bomb. The tools script gets the same parser because it
  runs standalone outside the sisyphus bundle.
  </details>

### 🪨 Chores

- [`30c5ce6`](https://github.com/r5n-labs/clis/commit/30c5ce6) chore: make the pre-commit hook lint again and migrate the biome preset
  <details>
  <summary>Details</summary>

  The hook's run template referenced {files} without a files command, so
  lefthook resolved an empty list and skipped linting on every commit
  ("no files for inspection"). stage_fixed already re-stages what Biome
  rewrites, so the trailing git add was redundant as well as fatal.
  
  Biome 2.5 renamed the recommended switch to a preset; apply the migration
  it reports on every check.
  </details>

### 🪨 Tests

- [`e9b35d1`](https://github.com/r5n-labs/clis/commit/e9b35d1) test(tools): restore PATH when delegating npm calls
  <details>
  <summary>Details</summary>

  A package-manager dispatcher can resolve npm by name after removing its own shim directory. Keeping the test interception directory on that path re-enters the interceptor and can hang indefinitely. Delegate with the original PATH and include captured subprocess output in failure diagnostics.
  </details>

### 🪨 CI

- [`1a827f2`](https://github.com/r5n-labs/clis/commit/1a827f2) ci: isolate Bun installations for concurrent runners
  <details>
  <summary>Details</summary>

  Self-hosted jobs share a home directory, so restoring Bun into the default path can overwrite an executable another job is starting. Install the selected version beneath each job's temporary directory and reuse the workspace setup action for frozen dependency installation.
  </details>

## 🐛 0.2.1 (2026-08-03)

### 🪨 Bug fixes

- [`3c1c836`](https://github.com/r5n-labs/clis/commit/3c1c836) fix: close post-release review findings across core, atlas, tools, and sisyphus
  <details>
  <summary>Details</summary>

  Applies every actionable finding from the post-merge reviews of the
  #29-#34 stack.
  
  sisyphus:
  - release-pr stages release-owned files before hashing, so newly created
    changelogs hash as tracked and publish-only no longer wedges on the
    recorded sourceHash; the committed tree carries the exact hashed state.
  - sis version routes on a real TTY, so flag-only invocations fail fast in
    CI instead of opening the package multiselect, and a terminal session
    prompts for a missing message; sis pr intersects each commit's coverage
    with the selected packages so narrowed stones no longer consume other
    packages' commits; corrupt stone files fail with the file path named;
    snapshot labels render the pinned version; schema drops nested required
    arrays that contradicted deep-merged partial configs; roll snapshots
    the config via ConfigManager.path; --abort documented.
  - Templates: ledger cache re-keyed sha-free so workflow_dispatch recovery
    restores the ledger and resumes; checkout pins the merge commit; ledger
    paths resolved via git rev-parse; GitLab keeps non-443 ports and fails
    loudly on a missing NPM_TOKEN. The repo workflow resumes an active
    ledger instead of dying at the active-release guard.
  
  core: the run() catch now covers the interactive path; interactive-menu
  Exits render cause chains via a shared helper; repeated flags report the
  canonical long name; Exit's default exit code and cause rendering are
  documented.
  
  atlas: multiline single-quoted and backtick dotenv values parse with Bun
  parity; env-file parse errors name the file; run rejects swallowed global
  flags with the passthrough hint; export validates --profile like run and
  refuses --stdout with --out; deliberate parser divergences documented.
  
  tools: failure reports include captured stderr/stdout; the manifest is
  restored even when re-reading it fails; concurrent-change aborts name the
  recovery command; a failed restore also removes the packed artifact; dead
  tag option deleted; tools joins the type-check fan-out with its own
  tsconfig; argument parsing gains tests and fixtures ignore global git
  signing config.
  
  Full suite: 640 tests pass (was 590), type-check clean across all five
  workspaces, builds pass.
  </details>

## ✨ 0.2.0 (2026-07-20)

### 🪨 Features

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup

### 🪨 Bug fixes

- [`faf57dd`](https://github.com/r5n-labs/clis/commit/faf57dd) fix(tools): reject publishing manifests that depend on private workspace packages

### 🪨 Chores

- [`9079453`](https://github.com/r5n-labs/clis/commit/9079453) chore: restore manifest formatting and sync lockfile after release
- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

## ✨ 0.1.0 (2026-07-20)

### 🪨 Bug fixes

- [`faf57dd`](https://github.com/r5n-labs/clis/commit/faf57dd) fix(tools): reject publishing manifests that depend on private workspace packages

### 🪨 Chores

- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

### 🪨 Features

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup

## 🐛 0.0.2 (2026-07-19)

### 🪨 Chores

- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

## 🐛 0.0.1 (2026-07-19)

### 🪨 Bug fixes

- [`1e05c63`](https://github.com/r5n-labs/clis/commit/1e05c63) fix(tools): resolve workspace and catalog protocols on publish with manifest restore
- [`fd66bc2`](https://github.com/r5n-labs/clis/commit/fd66bc2) fix(tsconfig): remove deprecated downlevelIteration to unblock CI
  <details>
  <summary>Details</summary>

  Option is deprecated as of TS 5.5+ and TS5101 fails the build with a
  non-zero exit. Target is ESNext so the flag has no runtime effect anyway.
  
  Also picks up a Biome auto-format on package.json (workspaces field).
  </details>

### 🪨 Tests

- [`4454834`](https://github.com/r5n-labs/clis/commit/4454834) test(core,sisyphus): add unit tests for pure functions (#11)

### 🪨 Chores

- [`5d3f8bc`](https://github.com/r5n-labs/clis/commit/5d3f8bc) chore: update workflows

### 🪨 Other changes

- [`698f737`](https://github.com/r5n-labs/clis/commit/698f737) [r5n-86] [Hydra] `update` command (#17)
- [`b1cd013`](https://github.com/r5n-labs/clis/commit/b1cd013) :tada
