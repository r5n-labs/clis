# Changelog

## 2027-01-02 - @r5n/argus@0.13.0, @r5n/ariadne@0.25.0, @r5n/atlas@0.14.0, @r5n/hydra@3.4.0, @r5n/sisyphus@0.23.0

**Packages**
- ✨ `@r5n/argus` 0.12.0 → 0.13.0
- ✨ `@r5n/ariadne` 0.24.0 → 0.25.0
- ✨ `@r5n/atlas` 0.13.0 → 0.14.0
- ✨ `@r5n/hydra` 3.3.0 → 3.4.0
- ✨ `@r5n/sisyphus` 0.22.0 → 0.23.0

### 🪨 Features
**Packages:** `@r5n/argus` · `@r5n/ariadne` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (8)</summary>

- [`22644ce`](https://github.com/r5n-labs/clis/commit/22644ce) feat(argus): follow path aliases and the packages of the repository (#357)
  <details>
  <summary>Details</summary>

  An import such as `@/queue` or `@acme/queue` was a name without code, so
  in a repository of many packages the model judged methods without what
  they call.
  
  Argus now looks such an import up in the `imports` of the nearest
  package.json, in `paths` and `baseUrl` of the nearest tsconfig.json with
  its relative `extends`, and in the packages of the repository by their
  names and `exports`. It reads these files as data, never looks into
  node_modules and never leaves the project. A file that cannot be read
  fails nothing and changes no context but that of an import which leads
  nowhere because of it.
  
  A target whose import now leads to code gets a new context, so its
  questions are asked again once: 3,307 of 7,947 targets in trpc, 9,802 of
  17,347 in TanStack Query, 2,561 of 5,942 in vite. Projects without such
  imports keep their plans and hashes. Planning these three takes up to a
  quarter longer, because the contexts hold more code.
  </details>
- [`5272b17`](https://github.com/r5n-labs/clis/commit/5272b17) feat(argus): review JavaScript (#355)
  <details>
  <summary>Details</summary>

  Argus read TypeScript and TSX but passed over .js, .mjs, .cjs and .jsx,
  so a mixed project was reviewed in part.
  
  The TSX grammar reads all four; what it refuses is listed under
  `skipped`. Targets, tests, comments and context are those of TypeScript.
  JavaScript adds CommonJS (`module.exports`, `exports.name`, a literal
  `require("./relative")`), methods on prototypes, and functions that are
  assigned to an object, which are targets named after the object and the
  property. A dynamic `require` stays unresolved and says so.
  
  Existing projects keep their plans: only new configurations, and those
  without an `include`, take the four patterns. The plans of four
  TypeScript projects, with more than 100,000 checks and their hashes, are
  the same as before. `run --dry-run` tells a person when `include` leaves
  JavaScript out, and the documents say how to keep built files out of a
  review.
  </details>
- [`68ed738`](https://github.com/r5n-labs/clis/commit/68ed738) feat: run on Alpine with a static program in the Linux packages (#350)
  <details>
  <summary>Details</summary>

  * feat: run on Alpine with a static program in the Linux packages
  
  Every Linux package now holds two programs: the one linked against glibc, as
  before, and a static one linked against musl. The launcher starts the static
  one where musl's loader stands or glibc's is missing, and still starts no other
  program to find out. So the CLIs run on Alpine and in images without any libc.
  
  The glibc program stays the default, because the static one is slower at heavy
  work: a plan of argus takes about a quarter longer, `ari verify --all` up to 90
  percent longer. Both start equally fast.
  
  The platform packages no longer declare `libc`, so npm installs them on Alpine.
  `pack.sh` refuses a package in which the two programs are swapped or one is
  missing, and the release checks the digest of both. BLOOD_NOTICES.md holds the
  licence of musl.
  
  * fix: keep glibc's program where a package adds the loader of musl
  
  Debian and Ubuntu with the musl package have both loaders, and the launchers
  then started the static program, which is slower at heavy work. Musl is the
  libc of the system only where its loader is a file, as in Alpine; those
  packages add a link.
  
  * ci: pack the static programs in the dry run too
  </details>
- [`403269c`](https://github.com/r5n-labs/clis/commit/403269c) feat(ariadne): say when a key needs a newer ari, and give editors a schema (#351)
  <details>
  <summary>Details</summary>

  A file below `.ari/` with a key that this ari does not know is refused. In a
  team with different versions nobody could tell a typo from an ari that is too
  old. The hint now also says to update this ari, with its version, when a newer
  one wrote the key.
  
  `pkg/ariadne/schema.json` describes `.ari/config.json` for editors, and
  `ari install` names it in a new configuration. An existing one stays as it is:
  it is committed, and no command should change it for an editor. The key changes
  neither the hash of the gates nor the trust record. A test compares the keys of
  the schema with those of the parser at every level.
  </details>
- [`c6347a7`](https://github.com/r5n-labs/clis/commit/c6347a7) feat(sisyphus): generate the workflow that cancels a replaced release (#348)
  <details>
  <summary>Details</summary>

  With `release.replaceWaiting` a newer release carries the changes of one that
  waits for its approval, but only this repository had the workflow that then
  cancels the older run. `sis init --ci release` and `--ci all` now write it for
  GitHub as `sis-replace-release.yml`.
  
  The generated release starts when its pull request merges, and GitHub names
  the head of the pull request for such a run. The script therefore asks which
  commit merged it, and takes the name of the release workflow from
  `RELEASE_WORKFLOW`. A test compares the template with the script that this
  repository runs.
  </details>
- [`9778aa5`](https://github.com/r5n-labs/clis/commit/9778aa5) feat(sisyphus): warn about settings without effect and fail a check that cannot release (#345)
  <details>
  <summary>Details</summary>

  A misspelt key in `.sisyphus/config.json` was ignored without a word, so
  `"relase"` published nothing and nobody knew why. Each unknown key now gives a
  warning on stderr with its path and, when one is close, the key that was
  probably meant. Unknown keys stay allowed, because an older sisyphus has to
  read the config of a newer one. The keys `plugins`, `scripts`, `stones` and
  `changelog.template`, which do nothing since 0.18, warn as well and leave the
  schema, and `init --default --force` no longer keeps `stones`.
  
  `sis check` exits 1 when the pending stones cannot be released together or one
  of them is invalid. It exited 0, so a CI job that ran it stayed green until the
  release failed. Its document gains `warnings`.
  </details>
- [`28817bf`](https://github.com/r5n-labs/clis/commit/28817bf) feat(sisyphus): release a minor for a breaking change below 1.0.0 (#343)
  <details>
  <summary>Details</summary>

  A `!` or a BREAKING CHANGE footer gave every package a major bump, so one such
  commit took a package from 0.x to 1.0.0 without anybody deciding it. Semantic
  Versioning promises nothing below 1.0.0, and 1.0.0 is the moment when a project
  starts to.
  
  A bump that sis derives from commits or from a pull request is now a minor for
  a package below 1.0.0, with a warning on stderr that names the command that
  releases 1.0.0. The change stays under "Breaking changes". Bumps that a person
  states are never lowered, and `commits.breakingBelowOne: "major"` releases
  1.0.0 as before.
  </details>
- [`0c12c6a`](https://github.com/r5n-labs/clis/commit/0c12c6a) feat(atlas): give the configuration a schema and name the update (#340)
  <details>
  <summary>Details</summary>

  Atlas refuses a key that it does not know. Editors had no schema to warn of a
  typo, and in a team with different versions nobody could tell a typo from a
  config that a newer Atlas wrote.
  
  `pkg/atlas/schema.json` describes the configuration, `atlas init` writes its
  address as the first key, and the hint for an unknown key names the running
  version and the command that updates it. The message, the `_tag` and the exit
  code stay as they were.
  </details>

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/atlas`

<details>
<summary>Commits (1)</summary>

- [`126bd1c`](https://github.com/r5n-labs/clis/commit/126bd1c) fix: survive long chains of profiles and marks that join in a prompt (#349)
  <details>
  <summary>Details</summary>

  Two inputs ended a program with a crash instead of an error or an answer:
  
  - Atlas resolved `extends` by recursion, so a chain of about 3000 profiles
    overflowed the stack (SIGSEGV, exit 139, nothing on stdout even with
    --json). The walk now keeps its own list.
  - A prompt on a narrow terminal stopped with a trap when somebody typed a
    character before one that joins it, such as two regional indicators: the
    pointer then stands inside a grapheme, and the scrolling went past it.
  
  Atlas also refuses to write a dotenv file with a name that it could not read
  back.
  
  Property tests now feed random and hand-made input to the readers of clikit
  and atlas: the command line, JSON, keys, prompts, dotenv files,
  configurations, profile graphs and paths. CI runs a few cases with fixed
  seeds; `scripts/test.sh <package> -k <area>: --fuzz 120s` runs as many as the
  time allows.
  </details>

</details>

### 🪨 Performance
**Packages:** `@r5n/sisyphus` · `@r5n/atlas` · `@r5n/argus`

<details>
<summary>Commits (3)</summary>

- [`113600f`](https://github.com/r5n-labs/clis/commit/113600f) perf(sisyphus): read many commits with a third of the memory (#356)
  <details>
  <summary>Details</summary>

  `sis version --from-commits` compared each file of each commit with the
  directory of every package, and looked packages up by walking the list.
  Twice the commits and twice the packages took 3.2 times the memory.
  
  The directories are indexed once, and a file asks only for the folders
  above it. Packages, stones and the files of the workspace are looked up in
  maps and sets as well. Most of the memory was git's: its cache of trees
  grows with a wide workspace, so the command now caps it, which costs no
  time in the histories of vite and changesets either.
  
  With 4,000 commits and 600 packages: 233 ms instead of 276, and 25 MB
  instead of 94. The answers are the same in 240 random workspaces with
  cycles, nested packages and prereleases, in 1,200 runs of both programs
  that include real releases.
  </details>
- [`c042133`](https://github.com/r5n-labs/clis/commit/c042133) perf: build the released programs for speed instead of the smallest size (#347)
  <details>
  <summary>Details</summary>

  `--opt s` in the place of `--opt z` plans an argus review in a fifth less
  processor time and answers `ari next` on a large memory in 0.10 s instead of
  0.13 s. Start-up stays at 2.5 ms. The programs grow by about a third, so
  sisyphus gets a budget of 4 MB; `--opt 3` gains little more.
  </details>
- [`5fe886f`](https://github.com/r5n-labs/clis/commit/5fe886f) perf(argus): plan a review with half the memory and less time (#346)
  <details>
  <summary>Details</summary>

  A plan of this repository (1,603 files, 91,710 questions) needed 1.67 GB. It
  now needs 0.81 GB and about a quarter less processor time, and its documents
  are the same byte for byte.
  
  - Questions about a target that rest on the same evidence share one context,
    which is built and hashed once. A dry run keeps only the sizes, the notes and
    the unresolved expressions of a context, and writes its document in chunks.
  - The sizes of questions and contexts are measured once and kept, and hashing
    no longer builds the JSON value of a context.
  - One git process makes the diffs of all changes. Paths that are not plain
    ASCII, or that differ only in case, which macOS keeps as one file, still get
    a process each.
  - Blood files are read without a copy of their syntax tree for each unit.
  
  `clikit.Outcome` says with `written` that a command has written its document
  itself.
  </details>

</details>

### 🪨 Tests
**Packages:** `@r5n/argus` · `@r5n/ariadne` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (2)</summary>

- [`8800e35`](https://github.com/r5n-labs/clis/commit/8800e35) test: wait for what happens instead of for a time (#353)
  <details>
  <summary>Details</summary>

  Some tests slept for a moment and expected something to have happened by then,
  or gave up after a few seconds, and failed on a machine under load. They now
  wait for the file, the process or the lock that they need: up to 30 seconds
  or longer, and say what was missing. Files that a test waits for and then reads
  are written under another name and renamed.
  </details>
- [`0d8a09d`](https://github.com/r5n-labs/clis/commit/0d8a09d) test: remove two races from the tests of ariadne and hydra (#342)
  <details>
  <summary>Details</summary>

  * test(ariadne): wait until a killed group is gone in both cases
  
  The test of the run state kills a group of processes and looks again. When the
  leader still ran, it waited only for the leader, so on a busy Linux runner the
  other member could still be there and the next look reported a group that
  outlived its run. The case without a leader already waited for the group.
  
  * test(hydra): order the runners by what is recorded, not by sleeps
  
  The test wants the first runner to be recorded last and delayed the runners by
  0.6 and 0.3 seconds for that. On a busy machine the difference was lost and the
  order changed. Each runner now waits until the next one is recorded.
  </details>

</details>

### 🪨 CI
**Packages:** `@r5n/argus` · `@r5n/ariadne` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (2)</summary>

- [`e94153a`](https://github.com/r5n-labs/clis/commit/e94153a) ci: notice every change of the command-line contract (#352)
  <details>
  <summary>Details</summary>

  From 1.0.0 on, commands, options, error tags and exit codes are a promise, and
  nothing noticed when a pull request removed or renamed one.
  
  `pkg/<cli>/contract.json` lists them for each CLI. `scripts/contract.sh`
  writes it from the help documents of the built program and from the tags in the
  sources, without descriptions, so better wording is no change. CI fails when
  the file is not current, and compares it with the commit where the pull request
  left develop. A removal, a new required value or a changed type is breaking:
  information in the job summary below 1.0.0, and a failure from 1.0.0 on unless
  a commit is marked as breaking. A removed command that became a retired path
  still answers, so it is no break.
  </details>
- [`ef7f1ba`](https://github.com/r5n-labs/clis/commit/ef7f1ba) ci: publish with npm provenance (#341)
  <details>
  <summary>Details</summary>

  The release turned provenance off when it ran on a self-hosted runner, which
  could not sign. GitHub's runners can, so npm now attaches a signed statement to
  every package that links it to this repository, the release commit and the
  workflow run.
  
  Tests pin that the release turns it on, that sis passes the variable on to
  npm, and that every published manifest names the repository that npm compares.
  </details>

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/ariadne` · `@r5n/argus` · `@r5n/sisyphus` · `@r5n/hydra`

<details>
<summary>Commits (4)</summary>

- [`9aed649`](https://github.com/r5n-labs/clis/commit/9aed649) fix(ariadne): survive non-ASCII commands and malformed git output (#362)
  <details>
  <summary>Details</summary>

  Five inputs trapped ariadne instead of returning a value or a fault:
  non-ASCII characters before a placeholder in configured agent commands
  (`with_places_filled`), non-ASCII characters in `git version` output
  (`first_version_in`), truncated or overflowing `git cat-file --batch`
  streams (`read_blobs_with`), malformed `git diff --raw` lines
  (`copy_changes`), and malformed `git status --porcelain` entries
  (`changed_paths_of`, `restore_entry`).
  
  Fix each without changing valid behaviour or weakening any gate, and
  add regression tests and seeded property tests covering ariadne's
  readers of hooks, .ari files, git and argus output, and agent settings.
  </details>
- [`3a98204`](https://github.com/r5n-labs/clis/commit/3a98204) fix(argus): survive non-ASCII numbers, combining marks and commit labels (#361)
  <details>
  <summary>Details</summary>

  Three inputs trapped argus instead of returning a value or a fault:
  a multi-byte character right after a leading `0` in `js_to_number`
  (such as `argus run --limit 0é`), a file name with five or more
  combining marks overflowing `u32` in `name_key`, and a non-ASCII
  commit reference sliced at 12 bytes in `baseline_label`.
  
  Fix each without changing the plan of any valid project, and add
  regression tests and seeded property tests covering argus's readers of
  sources, configuration, state, model responses, Git output and reports.
  </details>
- [`d1fdc8f`](https://github.com/r5n-labs/clis/commit/d1fdc8f) fix(sisyphus): accept any character in templates, titles and headings (#360)
  <details>
  <summary>Details</summary>

  Sisyphus cut texts at byte positions in some places, and a character of
  several bytes there ended it without an answer. An emoji in
  `commit.message` stopped `sis version --from-commits`, and an accented
  scope in the title of a pull request, such as `feat(é): x`, stopped
  `sis version --from-pr`. So did a heading in a stone that holds only a
  no-break space. These read whole characters now.
  
  Three more inputs ended it: a GitLab address without a project, a release
  ledger from after 2262, and a visibility timeout of millions of years.
  Each gets a typed error. A glob with tens of thousands of groups
  overflowed the stack; 1000 groups are the limit for one pattern, and a
  group may list any number of names as before.
  
  Property tests cover every reader of files, of Git's answers, and of
  answers from npm, GitHub and GitLab.
  </details>
- [`19e5f47`](https://github.com/r5n-labs/clis/commit/19e5f47) fix(hydra): keep the supervisor alive when its files hold impossible numbers (#358)
  <details>
  <summary>Details</summary>

  The supervisor runs for weeks without anybody watching, and a number that
  it could not add to ended it. In `alerts/queue.json` a time far outside
  the calendar was enough, or a large count of attempts, which kept it in a
  loop. So was an installation token of a GitHub App that had expired in
  1677.
  
  A queue with a time that no clock can tell counts as damaged now, as one
  that is no JSON does: the supervisor says so, goes on watching its
  runners, and names the file to move aside. Counts stop at the largest
  number.
  
  A newline in an argument of a systemd unit is written as `\n`, and reading
  a unit understands the escapes, so that Hydra recognises the definition
  that it wrote.
  
  Property tests cover every reader of files, of answers from GitHub and
  Discord, and of what ps, launchctl, systemctl and DNS print.
  </details>

</details>

## 2027-01-01 - @r5n/argus@0.12.0, @r5n/ariadne@0.24.0, @r5n/atlas@0.13.0, @r5n/hydra@3.3.0, @r5n/sisyphus@0.22.0

**Packages**
- ✨ `@r5n/argus` 0.11.0 → 0.12.0
- ✨ `@r5n/ariadne` 0.23.1 → 0.24.0
- ✨ `@r5n/atlas` 0.12.1 → 0.13.0
- ✨ `@r5n/hydra` 3.2.0 → 3.3.0
- ✨ `@r5n/sisyphus` 0.21.0 → 0.22.0

### 🪨 Features
**Packages:** `@r5n/argus` · `@r5n/ariadne` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (8)</summary>

- [`22644ce`](https://github.com/r5n-labs/clis/commit/22644ce) feat(argus): follow path aliases and the packages of the repository (#357)
  <details>
  <summary>Details</summary>

  An import such as `@/queue` or `@acme/queue` was a name without code, so
  in a repository of many packages the model judged methods without what
  they call.
  
  Argus now looks such an import up in the `imports` of the nearest
  package.json, in `paths` and `baseUrl` of the nearest tsconfig.json with
  its relative `extends`, and in the packages of the repository by their
  names and `exports`. It reads these files as data, never looks into
  node_modules and never leaves the project. A file that cannot be read
  fails nothing and changes no context but that of an import which leads
  nowhere because of it.
  
  A target whose import now leads to code gets a new context, so its
  questions are asked again once: 3,307 of 7,947 targets in trpc, 9,802 of
  17,347 in TanStack Query, 2,561 of 5,942 in vite. Projects without such
  imports keep their plans and hashes. Planning these three takes up to a
  quarter longer, because the contexts hold more code.
  </details>
- [`5272b17`](https://github.com/r5n-labs/clis/commit/5272b17) feat(argus): review JavaScript (#355)
  <details>
  <summary>Details</summary>

  Argus read TypeScript and TSX but passed over .js, .mjs, .cjs and .jsx,
  so a mixed project was reviewed in part.
  
  The TSX grammar reads all four; what it refuses is listed under
  `skipped`. Targets, tests, comments and context are those of TypeScript.
  JavaScript adds CommonJS (`module.exports`, `exports.name`, a literal
  `require("./relative")`), methods on prototypes, and functions that are
  assigned to an object, which are targets named after the object and the
  property. A dynamic `require` stays unresolved and says so.
  
  Existing projects keep their plans: only new configurations, and those
  without an `include`, take the four patterns. The plans of four
  TypeScript projects, with more than 100,000 checks and their hashes, are
  the same as before. `run --dry-run` tells a person when `include` leaves
  JavaScript out, and the documents say how to keep built files out of a
  review.
  </details>
- [`68ed738`](https://github.com/r5n-labs/clis/commit/68ed738) feat: run on Alpine with a static program in the Linux packages (#350)
  <details>
  <summary>Details</summary>

  * feat: run on Alpine with a static program in the Linux packages
  
  Every Linux package now holds two programs: the one linked against glibc, as
  before, and a static one linked against musl. The launcher starts the static
  one where musl's loader stands or glibc's is missing, and still starts no other
  program to find out. So the CLIs run on Alpine and in images without any libc.
  
  The glibc program stays the default, because the static one is slower at heavy
  work: a plan of argus takes about a quarter longer, `ari verify --all` up to 90
  percent longer. Both start equally fast.
  
  The platform packages no longer declare `libc`, so npm installs them on Alpine.
  `pack.sh` refuses a package in which the two programs are swapped or one is
  missing, and the release checks the digest of both. BLOOD_NOTICES.md holds the
  licence of musl.
  
  * fix: keep glibc's program where a package adds the loader of musl
  
  Debian and Ubuntu with the musl package have both loaders, and the launchers
  then started the static program, which is slower at heavy work. Musl is the
  libc of the system only where its loader is a file, as in Alpine; those
  packages add a link.
  
  * ci: pack the static programs in the dry run too
  </details>
- [`403269c`](https://github.com/r5n-labs/clis/commit/403269c) feat(ariadne): say when a key needs a newer ari, and give editors a schema (#351)
  <details>
  <summary>Details</summary>

  A file below `.ari/` with a key that this ari does not know is refused. In a
  team with different versions nobody could tell a typo from an ari that is too
  old. The hint now also says to update this ari, with its version, when a newer
  one wrote the key.
  
  `pkg/ariadne/schema.json` describes `.ari/config.json` for editors, and
  `ari install` names it in a new configuration. An existing one stays as it is:
  it is committed, and no command should change it for an editor. The key changes
  neither the hash of the gates nor the trust record. A test compares the keys of
  the schema with those of the parser at every level.
  </details>
- [`c6347a7`](https://github.com/r5n-labs/clis/commit/c6347a7) feat(sisyphus): generate the workflow that cancels a replaced release (#348)
  <details>
  <summary>Details</summary>

  With `release.replaceWaiting` a newer release carries the changes of one that
  waits for its approval, but only this repository had the workflow that then
  cancels the older run. `sis init --ci release` and `--ci all` now write it for
  GitHub as `sis-replace-release.yml`.
  
  The generated release starts when its pull request merges, and GitHub names
  the head of the pull request for such a run. The script therefore asks which
  commit merged it, and takes the name of the release workflow from
  `RELEASE_WORKFLOW`. A test compares the template with the script that this
  repository runs.
  </details>
- [`9778aa5`](https://github.com/r5n-labs/clis/commit/9778aa5) feat(sisyphus): warn about settings without effect and fail a check that cannot release (#345)
  <details>
  <summary>Details</summary>

  A misspelt key in `.sisyphus/config.json` was ignored without a word, so
  `"relase"` published nothing and nobody knew why. Each unknown key now gives a
  warning on stderr with its path and, when one is close, the key that was
  probably meant. Unknown keys stay allowed, because an older sisyphus has to
  read the config of a newer one. The keys `plugins`, `scripts`, `stones` and
  `changelog.template`, which do nothing since 0.18, warn as well and leave the
  schema, and `init --default --force` no longer keeps `stones`.
  
  `sis check` exits 1 when the pending stones cannot be released together or one
  of them is invalid. It exited 0, so a CI job that ran it stayed green until the
  release failed. Its document gains `warnings`.
  </details>
- [`28817bf`](https://github.com/r5n-labs/clis/commit/28817bf) feat(sisyphus): release a minor for a breaking change below 1.0.0 (#343)
  <details>
  <summary>Details</summary>

  A `!` or a BREAKING CHANGE footer gave every package a major bump, so one such
  commit took a package from 0.x to 1.0.0 without anybody deciding it. Semantic
  Versioning promises nothing below 1.0.0, and 1.0.0 is the moment when a project
  starts to.
  
  A bump that sis derives from commits or from a pull request is now a minor for
  a package below 1.0.0, with a warning on stderr that names the command that
  releases 1.0.0. The change stays under "Breaking changes". Bumps that a person
  states are never lowered, and `commits.breakingBelowOne: "major"` releases
  1.0.0 as before.
  </details>
- [`0c12c6a`](https://github.com/r5n-labs/clis/commit/0c12c6a) feat(atlas): give the configuration a schema and name the update (#340)
  <details>
  <summary>Details</summary>

  Atlas refuses a key that it does not know. Editors had no schema to warn of a
  typo, and in a team with different versions nobody could tell a typo from a
  config that a newer Atlas wrote.
  
  `pkg/atlas/schema.json` describes the configuration, `atlas init` writes its
  address as the first key, and the hint for an unknown key names the running
  version and the command that updates it. The message, the `_tag` and the exit
  code stay as they were.
  </details>

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/atlas`

<details>
<summary>Commits (1)</summary>

- [`126bd1c`](https://github.com/r5n-labs/clis/commit/126bd1c) fix: survive long chains of profiles and marks that join in a prompt (#349)
  <details>
  <summary>Details</summary>

  Two inputs ended a program with a crash instead of an error or an answer:
  
  - Atlas resolved `extends` by recursion, so a chain of about 3000 profiles
    overflowed the stack (SIGSEGV, exit 139, nothing on stdout even with
    --json). The walk now keeps its own list.
  - A prompt on a narrow terminal stopped with a trap when somebody typed a
    character before one that joins it, such as two regional indicators: the
    pointer then stands inside a grapheme, and the scrolling went past it.
  
  Atlas also refuses to write a dotenv file with a name that it could not read
  back.
  
  Property tests now feed random and hand-made input to the readers of clikit
  and atlas: the command line, JSON, keys, prompts, dotenv files,
  configurations, profile graphs and paths. CI runs a few cases with fixed
  seeds; `scripts/test.sh <package> -k <area>: --fuzz 120s` runs as many as the
  time allows.
  </details>

</details>

### 🪨 Performance
**Packages:** `@r5n/sisyphus` · `@r5n/atlas` · `@r5n/argus`

<details>
<summary>Commits (3)</summary>

- [`113600f`](https://github.com/r5n-labs/clis/commit/113600f) perf(sisyphus): read many commits with a third of the memory (#356)
  <details>
  <summary>Details</summary>

  `sis version --from-commits` compared each file of each commit with the
  directory of every package, and looked packages up by walking the list.
  Twice the commits and twice the packages took 3.2 times the memory.
  
  The directories are indexed once, and a file asks only for the folders
  above it. Packages, stones and the files of the workspace are looked up in
  maps and sets as well. Most of the memory was git's: its cache of trees
  grows with a wide workspace, so the command now caps it, which costs no
  time in the histories of vite and changesets either.
  
  With 4,000 commits and 600 packages: 233 ms instead of 276, and 25 MB
  instead of 94. The answers are the same in 240 random workspaces with
  cycles, nested packages and prereleases, in 1,200 runs of both programs
  that include real releases.
  </details>
- [`c042133`](https://github.com/r5n-labs/clis/commit/c042133) perf: build the released programs for speed instead of the smallest size (#347)
  <details>
  <summary>Details</summary>

  `--opt s` in the place of `--opt z` plans an argus review in a fifth less
  processor time and answers `ari next` on a large memory in 0.10 s instead of
  0.13 s. Start-up stays at 2.5 ms. The programs grow by about a third, so
  sisyphus gets a budget of 4 MB; `--opt 3` gains little more.
  </details>
- [`5fe886f`](https://github.com/r5n-labs/clis/commit/5fe886f) perf(argus): plan a review with half the memory and less time (#346)
  <details>
  <summary>Details</summary>

  A plan of this repository (1,603 files, 91,710 questions) needed 1.67 GB. It
  now needs 0.81 GB and about a quarter less processor time, and its documents
  are the same byte for byte.
  
  - Questions about a target that rest on the same evidence share one context,
    which is built and hashed once. A dry run keeps only the sizes, the notes and
    the unresolved expressions of a context, and writes its document in chunks.
  - The sizes of questions and contexts are measured once and kept, and hashing
    no longer builds the JSON value of a context.
  - One git process makes the diffs of all changes. Paths that are not plain
    ASCII, or that differ only in case, which macOS keeps as one file, still get
    a process each.
  - Blood files are read without a copy of their syntax tree for each unit.
  
  `clikit.Outcome` says with `written` that a command has written its document
  itself.
  </details>

</details>

### 🪨 Tests
**Packages:** `@r5n/argus` · `@r5n/ariadne` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (2)</summary>

- [`8800e35`](https://github.com/r5n-labs/clis/commit/8800e35) test: wait for what happens instead of for a time (#353)
  <details>
  <summary>Details</summary>

  Some tests slept for a moment and expected something to have happened by then,
  or gave up after a few seconds, and failed on a machine under load. They now
  wait for the file, the process or the lock that they need: up to 30 seconds
  or longer, and say what was missing. Files that a test waits for and then reads
  are written under another name and renamed.
  </details>
- [`0d8a09d`](https://github.com/r5n-labs/clis/commit/0d8a09d) test: remove two races from the tests of ariadne and hydra (#342)
  <details>
  <summary>Details</summary>

  * test(ariadne): wait until a killed group is gone in both cases
  
  The test of the run state kills a group of processes and looks again. When the
  leader still ran, it waited only for the leader, so on a busy Linux runner the
  other member could still be there and the next look reported a group that
  outlived its run. The case without a leader already waited for the group.
  
  * test(hydra): order the runners by what is recorded, not by sleeps
  
  The test wants the first runner to be recorded last and delayed the runners by
  0.6 and 0.3 seconds for that. On a busy machine the difference was lost and the
  order changed. Each runner now waits until the next one is recorded.
  </details>

</details>

### 🪨 CI
**Packages:** `@r5n/argus` · `@r5n/ariadne` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (2)</summary>

- [`e94153a`](https://github.com/r5n-labs/clis/commit/e94153a) ci: notice every change of the command-line contract (#352)
  <details>
  <summary>Details</summary>

  From 1.0.0 on, commands, options, error tags and exit codes are a promise, and
  nothing noticed when a pull request removed or renamed one.
  
  `pkg/<cli>/contract.json` lists them for each CLI. `scripts/contract.sh`
  writes it from the help documents of the built program and from the tags in the
  sources, without descriptions, so better wording is no change. CI fails when
  the file is not current, and compares it with the commit where the pull request
  left develop. A removal, a new required value or a changed type is breaking:
  information in the job summary below 1.0.0, and a failure from 1.0.0 on unless
  a commit is marked as breaking. A removed command that became a retired path
  still answers, so it is no break.
  </details>
- [`ef7f1ba`](https://github.com/r5n-labs/clis/commit/ef7f1ba) ci: publish with npm provenance (#341)
  <details>
  <summary>Details</summary>

  The release turned provenance off when it ran on a self-hosted runner, which
  could not sign. GitHub's runners can, so npm now attaches a signed statement to
  every package that links it to this repository, the release commit and the
  workflow run.
  
  Tests pin that the release turns it on, that sis passes the variable on to
  npm, and that every published manifest names the repository that npm compares.
  </details>

</details>

## 2027-01-01 - @r5n/sisyphus@0.21.0

**Packages**
- ✨ `@r5n/sisyphus` 0.20.0 → 0.21.0

### 🪨 Features
**Packages:** `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`d78a859`](https://github.com/r5n-labs/clis/commit/d78a859) feat(sisyphus): let a newer release replace one that waits for its approval (#336)
  <details>
  <summary>Details</summary>

  A release can wait for its approval while newer changes land. Both were then
  published one after the other, and the second one held only the packages that
  changed since, so the first could not simply be cancelled: its other packages
  would never have been published.
  
  With `release.replaceWaiting` on, `sis roll --pr` carries the stones of the
  waiting release into the next release pull request once something newer would
  be released. It is off by default. A release with any of its tags on origin is
  never replaced, because a roll pushes the tags before it publishes; without
  `release.tags` and `release.push` nothing would show that, so the setting then
  has no effect.
  
  Versions roll forward and the replaced ones stay a gap, as for a release that
  can never be published. Reusing them would break the case in which a person
  approves the waiting release after all.
  </details>

</details>

## 2027-01-01 - @r5n/ariadne@0.23.1, @r5n/atlas@0.12.1

**Packages**
- 🐛 `@r5n/ariadne` 0.23.0 → 0.23.1
- 🐛 `@r5n/atlas` 0.12.0 → 0.12.1

### 🪨 Build
**Packages:** `@r5n/ariadne` · `@r5n/atlas`

<details>
<summary>Commits (1)</summary>

- [`dd8fd3e`](https://github.com/r5n-labs/clis/commit/dd8fd3e) build(blood): build with Blood 0.0.30 (#333)
  <details>
  <summary>Details</summary>

  The current Blood refuses to work in a checkout that pins an older release,
  so everyone with an updated toolchain had to override the pin.
  
  No source changes: 0.0.30 leaves the library's signatures as they were, and
  the contents of the three locked packages are the same.
  
  For arm64 outside Windows, Blood now needs Clang 18, or Apple Clang 17. The
  action that installs Blood asks Linux arm64 runners for 18, and the documents
  name the new floors.
  </details>

</details>

## 2027-01-01 - @r5n/argus@0.11.0, @r5n/ariadne@0.23.0, @r5n/atlas@0.12.0, @r5n/hydra@3.2.0, @r5n/sisyphus@0.20.0

**Packages**
- ✨ `@r5n/argus` 0.10.3 → 0.11.0
- ✨ `@r5n/ariadne` 0.22.0 → 0.23.0
- ✨ `@r5n/atlas` 0.11.3 → 0.12.0
- ✨ `@r5n/hydra` 3.1.3 → 3.2.0
- ✨ `@r5n/sisyphus` 0.19.3 → 0.20.0

### 🪨 Features
**Packages:** `@r5n/argus` · `@r5n/ariadne` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (6)</summary>

- [`9db51d2`](https://github.com/r5n-labs/clis/commit/9db51d2) feat(clikit): print completion scripts for bash, zsh and fish (#325)
  <details>
  <summary>Details</summary>

  Every CLI can now print a completion script for bash, zsh and fish: `atlas
  completions zsh`, and the same for `sis`, `hydra`, `argus` and `ari`. After
  that, Tab offers commands and options, with their descriptions in zsh and
  fish, fixed values such as the presets of `argus config preset`, and file
  names elsewhere.
  
  - `clikit` makes the scripts from the tables that already describe the
  commands for the help and for `--help --json`, so a new command or option is
  in them without further work. The generator is
  `pkg/clikit/src/cli/completion/`, one file per shell.
  - The scripts are static. They call no program, so Tab does not start the
  CLI, and the one for bash needs no bash-completion and works in the bash 3.2
  of macOS.
  - In bash the script leaves file names to readline, which quotes them. So
  bash also offers file names where a command takes no argument, as after
  `atlas init`; zsh and fish offer nothing there.
  - After `atlas run`, Tab offers the commands and files of the shell. Bash
  offers files only when no command matches, when the word holds a slash, or
  when it is the whole name of a directory.
  - Behind a command, Tab offers only options that the command takes, so
  `--json` only where it is supported, and never `--interactive` or
  `--version`. Atlas does accept `--version` there, but its scripts do not
  offer it. Behind `--` no option is offered.
  - Behind an unknown word or `--` no command is offered, because the programs
  refuse one there. The exception is `--` directly behind `hydra`, `argus` or
  `ari`: they take a command there, but Tab does not offer it.
  - In bash a redirection without a blank, as in `hydra status>lo`, completes a
  file and not a command.
  - The `--no-` form of an option is described as what it does, such as `Turn
  off --push`.
  - `--home` of Hydra, which its command table does not list, is in its scripts
  too.
  - With `--json` the answer is `{ "shell", "script" }`. Another shell than
  these three is a usage error with exit code 2.
  - The READMEs say how to set it up. `sis` and `ari` also register their long
  names.
  
  Not covered: the value of an option completes as a file name, also where only
  a few words are valid, as for `sis version --bump`. A value written directly
  behind its short option, as in `-oalp`, is not completed. In bash 3.2,
  `--out=dir` gets a blank behind the slash when somebody took `=` out of
  `COMP_WORDBREAKS`.
  
  Behaviour change: one more command in every CLI, and in the help and `--help
  --json`. The interactive menus leave it out.
  </details>
- [`874f5e6`](https://github.com/r5n-labs/clis/commit/874f5e6) feat(argus): fail a run on open or confirmed findings (#315)
  <details>
  <summary>Details</summary>

  `argus run` exited 1 only for checks that it could not ask, so a CI job could
  not fail on what a review found. `argus run --fail-on <rule>` does that:
  
  - `candidates` exits 1 when there is an open candidate: the same rule as in
  `argus report list`. That is a check flagged by the thresholds of its
  question and not settled by a verdict, or one that could not be asked.
  - `confirmed` exits 1 when a result has the saved verdict `confirmed`.
  
  The usual text or JSON is printed either way. The JSON document gets `failOn:
  { rule, count, failed }`, and in text mode stderr names the rule, the number
  and the command that saves the results for a review. Only saved answers are
  judged, so with `--limit` or `--dry-run` stderr also says how many checks
  have no answer yet. Any other value is a usage error (exit 2).
  
  Without the option nothing changes: findings exit 0, blocked checks exit 1.
  </details>
- [`6543d69`](https://github.com/r5n-labs/clis/commit/6543d69) feat(argus): export the review candidates as SARIF (#314)
  <details>
  <summary>Details</summary>

  * feat(argus): export the review candidates as SARIF
  
  `argus report export --sarif [path]` writes the review candidates of
  the latest snapshot as SARIF 2.1.0, so GitHub code scanning and other
  CI systems can show them beside the code.
  
  * fix(argus): say only the question in a SARIF message
  
  The message repeated the text for the model. A colon or a backslash in a file name no longer makes the location absolute or points to another file. The documentation names the level of an answer without a queue and the permission that a private repository needs.
  </details>
- [`bb5cda6`](https://github.com/r5n-labs/clis/commit/bb5cda6) feat(sisyphus): read the packages and catalogs of pnpm workspaces (#313)
  <details>
  <summary>Details</summary>

  Sisyphus refused a pnpm repository with `NoWorkspaces`, because pnpm lists
  its packages in `pnpm-workspace.yaml` and Sisyphus read only the `workspaces`
  of `package.json`. It now reads that file too:
  
  - Packages. Without `workspaces` in the root `package.json`, the patterns
  come from `packages`, exclusions included. `workspaces` still wins when both
  exist.
  - Catalogs. `catalog:` specifiers in a published manifest resolve from
  `catalog` and `catalogs` of the file. An entry of the same name in
  `package.json` wins.
  - `sis --help` suggests `sis init` rather than `sis init --single` in such a
  repository.
  
  There is no YAML dependency. A small reader takes the subset that these three
  keys need: comments, block and flow lists, block maps and quoted text.
  Everything else in them, such as an anchor, a tag, a repeated key or a
  multi-line string, fails with `InvalidWorkspaces` and the line, because a
  guess could lose an exclusion and publish a package by mistake. Other
  top-level keys of the file are skipped.
  
  Difference from pnpm: pnpm always adds the root package. Sisyphus takes it
  only when a pattern names it, as it does for `workspaces`.
  
  Behaviour change: a repository that has `workspaces` and a
  `pnpm-workspace.yaml` now has the second file read when it publishes to npm,
  so a file that the reader refuses stops that release before anything is
  uploaded.
  </details>
- [`8cf58d0`](https://github.com/r5n-labs/clis/commit/8cf58d0) feat(hydra): show the load of each scope in status --github (#311)
  <details>
  <summary>Details</summary>

  * feat(hydra): show the load of each scope in status --github
  
  `hydra status --github` lists each runner with its online and busy
  state, but its summary counted only where runners are recorded. Whether
  a fleet is too small had to be counted by eye.
  
  * test(hydra): cover the load in cleanup --registrations --json
  
  The recordings leave the load out, so nothing noticed when that document lost it. One test had a placeholder left in the directory of its runner.
  </details>
- [`6eec544`](https://github.com/r5n-labs/clis/commit/6eec544) feat(atlas): report every problem of a profile with atlas check (#304)
  <details>
  <summary>Details</summary>

  * feat(atlas): report every problem of a profile with atlas check
  
  `atlas export` and `atlas run` stop at the first problem of a profile,
  so a config with several of them is repaired one run at a time. There
  was also no way to test a config, for example in CI, without writing a
  file or starting a program.
  
  * test(atlas): test that check sorts its keys
  
  The keys of the fixture were already in order, so an unsorted answer passed.
  </details>

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/ariadne` · `@r5n/argus` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (25)</summary>

- [`fc71a47`](https://github.com/r5n-labs/clis/commit/fc71a47) fix(ariadne): let an agent stop after it has written knowledge (#329)
  <details>
  <summary>Details</summary>

  When an agent ends its turn, the `stop` hook of ari sends it back to
  `ari done` if the files changed since the last gates ran. A note
  written with `ari note --global` counted as such a change, although the
  agent is told to record there what it learns. The agent then heard that
  its task "has changes that no gate has passed yet", ran every gate
  again for the same result, and could use up an attempt of the next
  stage.
  </details>
- [`5c47e46`](https://github.com/r5n-labs/clis/commit/5c47e46) fix(ariadne): hold a finishing commit to the contract that was frozen (#328)
  <details>
  <summary>Details</summary>

  Where a project sets `requireTask`, the pre-commit hook `ari scope
  --staged` accepts a commit that finishes a task when its files lie in
  the scope of the task. It took that scope from the staged contract
  without asking whether this is the contract that the task was done
  under. A scope that was widened after `ari done` therefore let any file
  through, and only `ari verify` refused it later, at the push or in CI.
  </details>
- [`33e5e7f`](https://github.com/r5n-labs/clis/commit/33e5e7f) fix: start the platform package of the launcher's own version (#327)
  <details>
  <summary>Details</summary>

  Since the launchers start no other program where npm and Bun put the
  packages, they look for the platform package beside their own first and
  in their own `node_modules` second. Node looks the other way round, and
  so does the slower search of the same launchers.
  </details>
- [`9e74c7b`](https://github.com/r5n-labs/clis/commit/9e74c7b) fix(sisyphus): refuse a history that a shallow clone cuts off (#326)
  <details>
  <summary>Details</summary>

  * fix(sisyphus): refuse a history that a shallow clone cuts off
  
  In a clone that does not hold the whole history, Sisyphus could release
  packages that nobody had changed, and said nothing.
  
  * docs(sisyphus): move the row about the base branch
  
  It stood where another open pull request adds one.
  
  * fix(sisyphus): name a fetch that brings a missing branch in
  
  In a clone of one branch the hinted command changed nothing. The documentation says what happens when the clone ends at the merge commit.
  </details>
- [`c790721`](https://github.com/r5n-labs/clis/commit/c790721) fix(clikit): end with 0 when the reader of stdout is gone (#324)
  <details>
  <summary>Details</summary>

  * fix(clikit): end with 0 when the reader of stdout is gone
  
  When the program that reads the output of a CLI ends early, as in `ari
  --help | head -1`, the CLI should end with exit code 0, as documented.
  Instead the operating system ended it with SIGPIPE, so a shell with
  `pipefail` saw exit code 141.
  
  * fix(clikit): end quietly when the reader is a closed socket or shares stderr
  
  macOS answers EINVAL for such a socket, and a write to stderr still raised SIGPIPE.
  </details>
- [`7ab0e39`](https://github.com/r5n-labs/clis/commit/7ab0e39) fix(sisyphus): never publish a prerelease as latest (#323)
  <details>
  <summary>Details</summary>

  * fix(sisyphus): never publish a prerelease as latest
  
  Sisyphus could publish a prerelease under the npm tag `latest`, which
  every `npm install` without a version takes.
  
  * test(sisyphus): move the tests of the dist-tags
  
  They stood where the pull request for the registries adds its own, so the two could not be merged after each other.
  
  * fix(sisyphus): refuse a release without a single npm dist-tag in roll --pr
  
  Publish-only refused it only once the versions were on the base branch.
  </details>
- [`668203e`](https://github.com/r5n-labs/clis/commit/668203e) fix(argus): count a flagged answer once (#322)
  <details>
  <summary>Details</summary>

  When a question listed the same answer twice in `flag`, its probability
  counted twice towards `minConcernProbability`. A check could then be
  flagged although the answer was not likely enough.
  </details>
- [`a598bf8`](https://github.com/r5n-labs/clis/commit/a598bf8) fix(argus): sort and search the report by the words it shows (#321)
  <details>
  <summary>Details</summary>

  * fix(argus): sort and search the report by the words it shows
  
  In the HTML report, the status column sorted by a value that the page
  does not show, and the search did not find names in the form in which
  the page writes them.
  
  * fix(argus): keep the order of the searched text
  
  A search over two neighbouring fields found less than before.
  </details>
- [`71e131d`](https://github.com/r5n-labs/clis/commit/71e131d) fix(argus): read Retry-After dates without a zone and ranges with a port (#320)
  <details>
  <summary>Details</summary>

  * fix(argus): read Retry-After dates without a zone and ranges with a port
  
  Two rules for requests to a model did not do what the documents say.
  
  * test(argus): name the forms of a Retry-After date
  
  The form of RFC 3339 needs a zone, so the test does not hold for every form.
  </details>
- [`463c71b`](https://github.com/r5n-labs/clis/commit/463c71b) fix(argus): end a Godot string after an escaped backslash (#319)
  <details>
  <summary>Details</summary>

  A Godot scene or resource with a string that ends in an escaped
  backslash, such as `path = "C:\\"`, could not be read. The scanner of
  the grammar looked only at the character before a quotation mark, so it
  took the closing one for an escaped one and read on to the next.
  </details>
- [`c28baa7`](https://github.com/r5n-labs/clis/commit/c28baa7) fix(sisyphus): read every commit of a GitLab merge request (#318)
  <details>
  <summary>Details</summary>

  `sis version --from-pr` lost commits of GitLab merge requests in four ways,
  so the stone listed no commits, only some of them, or a single one that stood
  for all:
  
  - Long requests. Only the first page was read, which holds 20 commits. All
  pages are read now.
  - Order. GitLab lists the newest commit first and GitHub the oldest. Sisyphus
  compares this list with the target branch to recognise a rebased request,
  which therefore never matched with more than one commit. The oldest now comes
  first.
  - Fast-forward merges. GitLab leaves `merge_commit_sha` empty for them, and
  Sisyphus took the request for one without commits. It now uses
  `squash_commit_sha`, or else the head of the source branch. That finds the
  commits when the source branch's own commits landed or were squashed. When
  GitLab rebased the request while merging, that head never reached the target
  branch: the stone now has one commit that stands for all, where it had none,
  or the commits from before the rebase when the clone has them. The packages
  are right in both cases. `version --from-commits` does not recognise the
  landed commits as covered and counts them again, as before.
  - Failures. A failed request for the commits counted as an empty list. It now
  fails the command with `ProviderRequestFailed`. A 404 still means no commits.
  
  Shallow clones. Git lists the whole tree as the files of the commit at the
  cut, which would put every package in the stone. When a request was merged
  without a merge commit, Sisyphus now takes that commit for missing: the
  packages come from the provider's list of changed files, and one commit
  stands for all. Requests with a merge commit and requests that are still open
  have this gap, as before.
  </details>
- [`69f139c`](https://github.com/r5n-labs/clis/commit/69f139c) fix(sisyphus): count a moved file for the package that it left (#317)
  <details>
  <summary>Details</summary>

  * fix(sisyphus): count a moved file for the package that it left
  
  A commit that moves a file from one package to another counted only for
  the package where the file is now. `git log --name-only` looks for
  renames by default and then prints the new path alone, so the package
  that lost the file got no stone, no version and no changelog entry from
  `version --from-commits`, or from `version --from-pr` when it reads the
  commits of a merged request. The file lists of GitHub and GitLab
  already gave both paths.
  
  * docs(sisyphus): move the row about moved files
  
  It stood where the pull request for the stone numbers adds one, so the two could not be merged after each other.
  
  * docs(sisyphus): name every command that counts moved files
  
  An open pull request and the stones of roll --pr read the same commits.
  </details>
- [`1c91909`](https://github.com/r5n-labs/clis/commit/1c91909) fix(argus): follow calls in GDScript lambdas and super() (#316)
  <details>
  <summary>Details</summary>

  * fix(argus): follow calls in GDScript lambdas and super()
  
  In GDScript, Argus did not look into lambdas and did not follow a bare
  `super()`. A review of a method that does its work in a callback, such
  as `button.pressed.connect(func(): save())`, was therefore asked
  without the code that the callback calls, and an overriding method
  without the one it extends.
  
  * fix(argus): keep the value of a GDScript variable that a lambda assigns to
  
  A lambda captures by value, so the outer variable still has what it had. A parameter of a class-level lambda now hides get_node, and a method that calls super() is a caller of the method it extends.
  </details>
- [`117afcc`](https://github.com/r5n-labs/clis/commit/117afcc) fix(sisyphus): publish to the registry of the package's scope (#312)
  <details>
  <summary>Details</summary>

  A package could be checked and published against another registry than the
  one of its scope, in the worst case the public one. Sisyphus passes the
  registry to npm as a flag, which overrides everything else, and it found the
  wrong one in two cases:
  
  - The scope registry in the manifest. `"publishConfig": { "@acme:registry":
  "https://npm.acme.dev" }` was not read, although npm honours it. Only
  `publishConfig.registry` was.
  - The scope registry in `.npmrc`, in an npm workspace. `npm config get`
  refuses to run in a member of a workspace (`ENOWORKSPACES`). Sisyphus took
  the refusal for a missing setting and went on to `publishConfig.registry` or
  `NPM_CONFIG_REGISTRY`. It now asks in the directory that `npm prefix` names,
  which is where `npm publish` reads those settings.
  
  The order is now: `publishConfig["<scope>:registry"]` for the package's own
  scope, npm's scope registry, `publishConfig.registry`, the environment, npm's
  default. A value that is not an HTTP or HTTPS URL, or that carries
  credentials, is refused with a message that names the key. Keys for another
  scope are ignored.
  
  Behaviour change: packages whose scope has a registry of its own now go
  there. A release that an older version began keeps the registry that its
  ledger recorded.
  </details>
- [`77b5d86`](https://github.com/r5n-labs/clis/commit/77b5d86) fix(hydra): supervise the runners when the alerts cannot be used (#310)
  <details>
  <summary>Details</summary>

  When the alert queue could not be used, the supervisor did nothing at
  all. A damaged `alerts/queue.json`, a sink that could not be set up or
  a full disk ended every pass before the first runner was looked at, so
  runners that were down stayed down.
  </details>
- [`0569e21`](https://github.com/r5n-labs/clis/commit/0569e21) fix(hydra): keep cleanup --work away from links and live runners (#309)
  <details>
  <summary>Details</summary>

  `hydra cleanup --work` empties the `_work` directory of each stopped runner.
  It got two things wrong, and both could delete files that are in use:
  
  - A linked `_work`. When `_work` was a symbolic link, for example to a larger
  disk that other programs use as well, everything behind the link was deleted.
  Such a runner is now left alone, and the command says so: `left alone, _work
  is a symbolic link: r-1`. The JSON document names these runners in `linked`.
  - A runner taken for stopped. Only the pid file was asked, so a runner that
  was started by hand, or whose `.pid` was missing or old, lost its workspace
  during a job. A runner now counts as running when `run.sh`, `Runner.Listener`
  or `Runner.Worker` runs from its directory, or when its pid file names a
  process that did not start after the file was written.
  
  Behaviour change: people who link `_work` on purpose have to empty the target
  themselves.
  </details>
- [`3e96e33`](https://github.com/r5n-labs/clis/commit/3e96e33) fix(clikit): escape control characters in failures (#308)
  <details>
  <summary>Details</summary>

  * fix(clikit): escape control characters in failures
  
  Atlas and Ariadne wrote failures to the terminal as they were, so a
  control character in a file name, a config value or the output of
  another program reached the terminal: it could change the window title,
  move the cursor or hide text. `atlas profiles` did the same with names
  and descriptions from a project's config, which may come from somebody
  else's repository.
  
  * fix(clikit): escape every control character in a JSON failure
  
  JSON escapes only those below U+0020, so U+009D and the like still reached the terminal, and atlas profiles <name> printed them in the profile.
  </details>
- [`b1e2624`](https://github.com/r5n-labs/clis/commit/b1e2624) fix(argus): follow this return types and signatures without a body (#307)
  <details>
  <summary>Details</summary>

  Argus follows the declared return types of TypeScript functions to find what
  a chain of calls uses. Two kinds were lost, so the called methods were
  missing from the reviewed context and listed as unresolved:
  
  - A method that returns `this`, as in a builder: `b.next().next()`. It now
  gives the type of the receiver of the call, including a subclass.
  - A signature without a body: `declare function`, an interface method and an
  abstract method. Their declared return types are now recorded by the same
  code as those of functions. An overloaded function still gives the type of
  its implementation.
  
  A method that an interface inherits from another interface is still not
  followed; the guide says so.
  
  Behaviour change: the context of checks on such code grows, so their saved
  answers no longer match and the next run asks them again. Checks on other
  code keep theirs.
  </details>
- [`e8aec66`](https://github.com/r5n-labs/clis/commit/e8aec66) fix(sisyphus): number a new stone after the highest pending one (#306)
  <details>
  <summary>Details</summary>

  * fix(sisyphus): number a new stone after the highest pending one
  
  A new stone was numbered after the count of the pending stones. After
  `0001-a` and `0002-b`, deleting `0001-a` and adding a stone gave a
  second `0002`. The number orders the stones in listings and changelogs,
  so the new stone could come before an older one.
  
  * fix(sisyphus): count every id that starts with a number
  
  An id such as 0011_notes was ignored, because only the text before the first hyphen counted. The guide also names the stones of a release pull request and the id of merged stones.
  </details>
- [`ffb18f8`](https://github.com/r5n-labs/clis/commit/ffb18f8) fix(sisyphus): compare commits.skip.authors without regard to case (#305)
  <details>
  <summary>Details</summary>

  The configuration guide says that `commits.skip` and `pr.skip` compare
  authors without regard to case. Only `pr.skip` did.
  `commits.skip.authors` compared them exactly, so `R5N-BOT[bot]` did not
  skip the commits of `r5n-bot[bot]` and they went into stones and
  changelogs.
  </details>
- [`8c02160`](https://github.com/r5n-labs/clis/commit/8c02160) fix(hydra): keep the old runner files until the new ones are in place (#303)
  <details>
  <summary>Details</summary>

  * fix(hydra): keep the old runner files until the new ones are in place
  
  `hydra update` deleted the old files of a runner before it put the new
  ones in place, and it had stopped the runner first. When the second
  step failed, for example on a full disk, the runner was left with
  neither version and stayed stopped.
  
  * fix(hydra): bring the whole old version back after a stopped update
  
  Recovery put back only the old files whose names were missing and deleted the rest, so a second failure left a mix of two versions. A runner in the middle of a swap is no longer started or taken for up to date, and cleanup keeps the version it needs. The failure now also says why a runner stays stopped.
  
  * test(hydra): give a cleanup test the programs that it may start
  
  Another open pull request makes the cleanup look for running runners, and the test would not compile together with it.
  </details>
- [`77bebaa`](https://github.com/r5n-labs/clis/commit/77bebaa) fix(sisyphus): find the release pull request without its label and never a fork's (#302)
  <details>
  <summary>Details</summary>

  `sis roll --pr` found its open release pull request only by the label
  `sisyphus-release`. When the label was missing, because somebody
  removed it or because adding it had failed, the next run tried to open
  a second pull request for the same branch, and the release workflow
  failed until someone put the label back.
  </details>
- [`dec588b`](https://github.com/r5n-labs/clis/commit/dec588b) fix(sisyphus): generate GitLab jobs that can run (#301)
  <details>
  <summary>Details</summary>

  * fix(sisyphus): generate GitLab jobs that can run
  
  The GitLab jobs that `sis init --ci` generates could not run. They used
  `oven/bun:alpine`, for which Sisyphus has had no binary since 0.18, and
  they did not install `curl`, which carries every call to the GitLab
  API. The documentation asked people to repair the generated file by
  hand.
  
  * docs(sisyphus): name the selection that sis init --ci needs
  
  The command as written was a usage error. The hint for a missing curl named the package manager of Alpine, which Sisyphus does not support.
  </details>
- [`df055b2`](https://github.com/r5n-labs/clis/commit/df055b2) fix(atlas): suggest a project config beside an empty global one (#300)
  <details>
  <summary>Details</summary>

  After `atlas init --global`, `atlas` in a project directory no longer
  suggested `atlas init`, although the reference says it does while no
  project config exists. The suggestion got lost when the global config
  had no profiles yet, which is exactly the state after `atlas init
  --global`, and when a default profile was not defined.
  </details>
- [`22a0560`](https://github.com/r5n-labs/clis/commit/22a0560) fix(atlas): refuse a config that cannot be inspected and follow links in --cwd (#299)
  <details>
  <summary>Details</summary>

  Atlas could silently use the wrong config. A project config that it
  could not look at counted as absent, so Atlas went on to a parent
  directory or to the global config, although the reference promises a
  refusal. And `--cwd` through a symbolic link searched above the link
  instead of above the directory it leads to.
  </details>

</details>

### 🪨 Tests
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`5bf41d2`](https://github.com/r5n-labs/clis/commit/5bf41d2) test(ariadne): stop two tests from failing by chance (#330)
  <details>
  <summary>Details</summary>

  Two tests of Ariadne failed now and then on Linux, most recently in the
  checks of #321 and #325. Both compare what ari does with the recordings
  of the TypeScript version, and both depended on chance. Only the tests
  change.
  </details>

</details>

### 🪨 Build
**Packages:** `@r5n/argus` · `@r5n/ariadne` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`bdd960f`](https://github.com/r5n-labs/clis/commit/bdd960f) build(blood): build with Blood 0.0.29 (#331)
  <details>
  <summary>Details</summary>

  The current Blood refuses to work in a checkout that pins an older release,
  so everyone with an updated toolchain had to override the pin.
  
  Taking over a standard descriptor with `std.os.from_raw` needs `std.os.Libc`
  since 0.0.29. clikit does that to ask the terminal for its width and to put it
  in raw mode, so every caller up to `main` names the service now.
  
  The YAML package has one parse function with options in place of many, and it
  refuses a byte order mark outside quotes, as YAML 1.2 does. ari therefore
  refuses such a contract, knowledge entry or pack. What ari writes itself
  stands in quotes and is read as before.
  </details>

</details>

## 2026-12-30 - @r5n/ariadne@0.22.0

**Packages**
- ✨ `@r5n/ariadne` 0.21.0 → 0.22.0

### 🪨 Features
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`4210296`](https://github.com/r5n-labs/clis/commit/4210296) feat(ariadne): tell when knowledge may be outdated, and which changed lines no check notices (#297)

</details>

## 2026-12-29 - @r5n/ariadne@0.21.0

**Packages**
- ✨ `@r5n/ariadne` 0.20.1 → 0.21.0

### 🪨 Features
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`573ca98`](https://github.com/r5n-labs/clis/commit/573ca98) feat(ariadne): remove merged tasks and repeated knowledge with ari compact (#295)
  <details>
  <summary>Details</summary>

  * feat(ariadne): remove merged tasks and repeated knowledge with ari compact
  
  * fix(ariadne): keep both notes with an option of its own and link versions on request
  
  * test(ariadne): leave --keep-both out of the TypeScript comparisons
  
  * test(ariadne): wait until the killed agent group is gone
  </details>

</details>

## 2026-12-29 - @r5n/argus@0.10.3, @r5n/ariadne@0.20.1, @r5n/atlas@0.11.3, @r5n/hydra@3.1.3, @r5n/sisyphus@0.19.3

**Packages**
- 🐛 `@r5n/argus` 0.10.2 → 0.10.3
- 🐛 `@r5n/ariadne` 0.20.0 → 0.20.1
- 🐛 `@r5n/atlas` 0.11.2 → 0.11.3
- 🐛 `@r5n/hydra` 3.1.2 → 3.1.3
- 🐛 `@r5n/sisyphus` 0.19.2 → 0.19.3

### 🪨 Performance
**Packages:** `@r5n/argus` · `@r5n/ariadne` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`d66e7d3`](https://github.com/r5n-labs/clis/commit/d66e7d3) perf: start the CLIs without other programs on the way (#292)
  <details>
  <summary>Details</summary>

  The launchers of atlas, hydra, sisyphus and argus asked uname twice, readlink
  and dirname before they started the program. On macOS each of these costs about
  as much time as the CLI itself, so a start took 21 ms, of which the CLI needed 3.
  They now work as the launcher of ariadne does: where npm and Bun put the
  packages, they start nothing but the program, and a start takes 9 ms. The
  launcher of ariadne also knows the links that npm makes in a project.
  </details>

</details>

### 🪨 CI
**Packages:** `@r5n/argus`

<details>
<summary>Commits (1)</summary>

- [`e80de88`](https://github.com/r5n-labs/clis/commit/e80de88) ci: share the tests out over parallel jobs and run none twice for a release (#291)
  <details>
  <summary>Details</summary>

  * ci: share the tests out over parallel jobs and run none twice for a release
  
  Brings back #288, which #289 took out so that two prepared releases could push
  their tags: GitHub refuses a tag from the workflow token when the workflow files
  of its commit differ from those on develop. Both releases are out. AGENTS.md now
  says to merge no such change while a release waits.
  
  * test(argus): say that an answer has ended only once its output is closed
  
  The fake curl of the signal tests announced its end while its output was still
  open. On a busy runner the signal then came before argus had the third answer.
  </details>

</details>

## 2026-12-29 - @r5n/ariadne@0.20.0

**Packages**
- ✨ `@r5n/ariadne` 0.19.3 → 0.20.0

### 🪨 Features
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`af5c9f5`](https://github.com/r5n-labs/clis/commit/af5c9f5) feat(ariadne): support Antigravity CLI and more ways to run OpenCode (#286)
  <details>
  <summary>Details</summary>

  * feat(ariadne): support the Antigravity CLI
  
  Gemini CLI has served no personal account since 18 June 2026, and Google
  moves its users to the Antigravity CLI (agy). `gemini` stays as it is, and
  `antigravity` stands beside it as the sixth agent.
  
  - Project hooks go to .agents/hooks.json, those of a person to
    ~/.gemini/config/hooks.json. They give the context at the start of a
    session, refuse edits outside the scope and commands that only people may
    run, and keep the agent working until the gates have passed.
  - The file holds named hooks. ari writes `ari` in a project and `ari-user`
    in the home, because switching a name off in one file switches it off in
    every file. What stands under other names is kept byte for byte.
  - One mistake in hooks.json switches off every hook in it without a word,
    so ari refuses to write into a file that agy cannot read. A guard that
    gets no answer prints the refusal itself, because agy lets a tool run
    when its hook fails.
  - `ari agents add antigravity` starts tasks with --mode accept-edits, and
    reviews with rules that deny writing, commands, MCP servers and the web.
  - run.usage reads antigravity-json and antigravity-stream-json, and
    ANTIGRAVITY_AGENT tells that the agent started ari.
  - The copy for a reviewer also withholds .agent, _agents and _agent.
  
  Checked with agy 1.6.4 on macOS, in a home of its own and with a local
  program in the place of the model. Not verified: sessions with a Google
  account or a real model, the trust prompt and the notice in the terminal
  interface, the app, Linux and Windows. The rules of the review for MCP
  servers and web pages rest on the documentation of agy.
  
  * test(ariadne): prove that tasks which change one file take turns
  
  Two tasks with the same file in their scope run one after another under
  `ari run --all --workers`, and the second starts from the work of the
  first. A task that changes a file waits for those that lock it, and tasks
  that only lock it run side by side. This worked already; a story with real
  workers now shows it for one shared file, and the guides say that such a
  file belongs in `scope`, because `lock` means that nobody changes it.
  
  * feat(ariadne): let a person choose how OpenCode works on tasks
  
  `ari agents add opencode` takes three options, each for a flag of
  `opencode run`. Without them the preset stays as it was.
  
  - `--service` leaves `--standalone` out. OpenCode then uses its background
    service when one runs, and a private server otherwise, so ari has nothing
    to detect and starts nothing. Many workers start faster that way. After a
    SIGKILL the service goes on with a turn, which the reference says.
  - `--auto` approves whatever no rule denies, such as reading .env files. It
    stays off unless asked for, and ari does not carry the trust of a person
    over: the agent starts once a person has run `ari approve --config`.
  - `--archived` marks the sessions as archived. It is no default, because an
    OpenCode without the flag ends with an error.
  
  Checked with OpenCode 2.6.7 on macOS, in a home of its own with a service of
  its own and with a local program in the place of the model. Not verified:
  the start times and database locks that many workers with a private server
  are said to meet. Ten of them at once started in 1.5 seconds here.
  
  * feat(ariadne): let OpenCode review
  
  The preset `opencode` offered the task role only, because OpenCode has no
  read-only mode and its agent `plan` may run commands. It now has a review
  command as well, so `ari agents add opencode --role review`, `--role both`
  and `ari install --review-agent opencode` work.
  
  - The command passes an agent of ari's own, `ari-review`, in the variable
    OPENCODE_CONFIG_CONTENT. It may read, glob and grep, and nothing else.
  - The check that every reviewer passes is unchanged: a file changed in the
    copy or in the working tree is no pass.
  - `--service`, `--auto` and `--archived` change the task command only, and
    are refused for a reviewer: a running service does not take the rules.
  - `ari doctor` looks for the program behind `env` and its variables.
  
  The recordings of TypeScript hold refusals of OpenCode as a reviewer. Those
  steps leave the comparison, and tests of their own hold the new behaviour.
  
  Checked with OpenCode 2.6.7 on macOS, with a local program in the place of
  the model that called every writing tool: each call was refused, and no
  file changed. Not verified: a review by a real model, and other systems.
  
  * docs(ariadne): say who has to update before Antigravity hooks are committed
  </details>

</details>

## 2026-12-28 - @r5n/argus@0.10.2, @r5n/ariadne@0.19.3, @r5n/atlas@0.11.2, @r5n/hydra@3.1.2, @r5n/sisyphus@0.19.2

**Packages**
- 🐛 `@r5n/argus` 0.10.1 → 0.10.2
- 🐛 `@r5n/ariadne` 0.19.2 → 0.19.3
- 🐛 `@r5n/atlas` 0.11.1 → 0.11.2
- 🐛 `@r5n/hydra` 3.1.1 → 3.1.2
- 🐛 `@r5n/sisyphus` 0.19.1 → 0.19.2

### 🪨 Refactoring
**Packages:** `@r5n/argus` · `@r5n/ariadne` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`9848968`](https://github.com/r5n-labs/clis/commit/9848968) refactor: move the packages to pkg and what they share beside it (#284)

</details>

## 2026-12-28 - @r5n/ariadne@0.19.2

**Packages**
- 🐛 `@r5n/ariadne` 0.19.1 → 0.19.2

### 🪨 Performance
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`33a3ac8`](https://github.com/r5n-labs/clis/commit/33a3ac8) perf(ariadne): choose the next action without copying the tasks (#282)
  <details>
  <summary>Details</summary>

  ## Why
  
  `ari next` was the one measured command that was no faster than its TypeScript version, and it needed more memory. The hook that runs at the start of every agent session had the same cost.
  
  - To choose the next action, ari copied the whole list of tasks up to seven times, records and evidence included. It now goes through the one list that it has read.
  - To see whether the `lock` of a ready task matches a file, ari read and hashed every such file, then used only the names. It now asks for the names.
  
  ## Result
  
  Measured on a repository with 400 files in `.ari/tasks`, against the build of #281, on a busy machine. Instructions vary by a few per cent between runs.
  
  | | Before | After |
  |---|---|---|
  | `ari next`, processor time | 670 ms | 295 ms |
  | `ari next`, peak memory | 163 MB | 38 MB |
  | `ari next`, instructions | 3.1 G | 1.1 G |
  | start of a session, peak memory | 165 MB | 43 MB |
  | start of a session, instructions | 4.4 G | 2.2 G |
  
  The answers of `next`, `task`, `context`, `memory --search` and the hook are the same, byte for byte.
  
  ## Changed behaviour
  
  `ari next` used to fail with `EACCES` when a ready task locks a file that ari may not read. It now names the next action, and `ari task <id> --start` still refuses that task with the same error. The difference is in `ariadne/docs/changes-from-ts.md`.
  
  ## Checks
  
  - Both versions give the same answer for ten kinds of lock: a file, a link, a dangling link, an ignored file, a path behind a link, a deleted file, a directory and others. The eleventh and twelfth hold an unreadable file, as above.
  - A new test holds `files_matching` against the names in `file_hashes` for six lists of globs, and shows that it reads no file.
  </details>

</details>

## 2026-12-28 - @r5n/argus@0.10.1, @r5n/ariadne@0.19.1, @r5n/atlas@0.11.1, @r5n/hydra@3.1.1, @r5n/sisyphus@0.19.1

**Packages**
- 🐛 `@r5n/argus` 0.10.0 → 0.10.1
- 🐛 `@r5n/ariadne` 0.19.0 → 0.19.1
- 🐛 `@r5n/atlas` 0.11.0 → 0.11.1
- 🐛 `@r5n/hydra` 3.1.0 → 3.1.1
- 🐛 `@r5n/sisyphus` 0.19.0 → 0.19.1

### 🪨 Performance
**Packages:** `@r5n/argus` · `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`74b691c`](https://github.com/r5n-labs/clis/commit/74b691c) perf: smaller and faster argus and ariadne (#281)
  <details>
  <summary>Details</summary>

  Makes the programs smaller and faster without changing what they do.
  
  **argus**
  - The large parse tables are packed and unpacked in memory for the language that a run needs: 6,002,321 → 2,733,041 bytes on macOS arm64, and the size budget goes from 7 to 4 MiB. `argus/native/verify.sh` proves that they equal the vendored tables, every parse step included.
  - `run --dry-run` hashes a context once for the questions that share it: 12.7 → 7.6 s without changed files, 28.0 → 20.9 s with 639 (processor time, median of 15 pairs).
  - A small run needs about 13 MB of memory instead of 8 MB.
  
  **ariadne**
  - Every command runs under one console layer and one progress layer. Blood compiles what runs below a layer once for each type of it, so `--json` was a second copy of nearly every command: 5,273,317 → 5,005,605 bytes on macOS arm64.
  - Listing tasks no longer puts together the path of every hash in every record.
  - `ari propose` reads one task again after it filed a proposal, not every task of every worktree.
  - The guard of the files of ari asks git only about the places that it searches, so git no longer hashes the whole project a second time for it. It still asks anew after every gate; a test compares both questions in 25 kinds of repository.
  - `propose --contract` 1,379 → 669 ms, `task` 471 → 367 ms on a repository with 560 task files (processor time, median of 15 pairs).
  </details>

</details>

### 🪨 Tests
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`10c14b8`](https://github.com/r5n-labs/clis/commit/10c14b8) test(ariadne): keep the real records that two tests read as a fixture (#280)
  <details>
  <summary>Details</summary>

  Two tests of ariadne compared the real task records in this repository's `.ari/` with what the TypeScript version read in them. #279 removed `.ari/`, so both fail on `develop`.
  
  - `ariadne/fixtures/records.tar.xz` (710 KB) holds the 471 records, contracts and notes that the recording knows. The tests unpack it into a temporary directory.
  - The comparison is stricter: every file must have an answer in the recording. Files that it did not know used to be passed over.
  
  Both tests pass on macOS, and the first fails when one byte of one file changes.
  </details>

</details>

### 🪨 Chores
**Packages:** `@r5n/argus` · `@r5n/ariadne` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`bcc12c5`](https://github.com/r5n-labs/clis/commit/bcc12c5) chore: remove the TypeScript code and its toolchain (#276)
  <details>
  <summary>Details</summary>

  * chore(ari): plan the removal of the TypeScript code and its toolchain
  
  * refactor: delete the TypeScript that nothing runs any more
  
  The former shared package, its builder, the publishing of TypeScript
  packages and the scripts that recorded what the TypeScript programs
  answered. The recordings stay, the Blood tests read them. The branch
  old/legacy keeps all of it.
  
  * test(sisyphus): compare with the recordings only, without Bun or TypeScript
  
  The stand-in servers run on Node, which npm needs anyway, and the generated
  workflows are read with the yaml package of Blood. The code that asked the
  TypeScript sisyphus for new recordings is gone, and with it the one test that
  did nothing without it.
  
  * docs: describe a repository of Blood programs without a TypeScript toolchain
  
  * test(hydra): compare with the recordings only, without TypeScript
  
  The code that asked the TypeScript hydra for new recordings is gone, with the
  inputs and the second homes that only it used. Two GitHub tests compared a
  recording with a constant unless they were recording; they now run the client
  against the stand-in gh and curl. The test of a real curl against a server of
  the TypeScript code could only run while recording and is deleted.
  
  * refactor(argus): draw the HTML report with plain JavaScript
  
  The viewer was written in React and TypeScript and needed Bun, one pinned
  release of it, to be bundled into the program. It is now a few JavaScript
  modules and a stylesheet that a browser runs as they are. `embed.sh` joins
  them into the one script of the page and writes the Blood source, and a
  test fails while that source is older than the modules.
  
  The page shows, filters, sorts, pages and copies the same; its style is
  the same file. Prism stays, as an unchanged copy of the 31 components in
  use with its licence. React and banditypes are gone from the page, which
  makes every report about 217 KB smaller.
  
  The tests run with `node --test` and no package.
  
  * test(argus): drop the mode that recorded the TypeScript Argus
  
  The reference scripts that answered while recording are gone, so nothing
  can record again. Seven tests ran only then and returned at once
  otherwise; they go with the inputs, plans and temporary directories that
  only the TypeScript side read. What compares the program with a recording
  stays as it was, and no recording changes.
  
  * refactor(argus): check scripts and grammars without Bun
  
  `sparse-tables` is awk now. `verify.sh` proves with it, on every run, that
  the three sparse parsers give back what tree-sitter generated, which
  `bun test` did before. `regenerate.sh` lets tree-sitter run the grammars
  with Node.js.
  
  The smoke test has the questions of its project answered by a stand-in
  for the model and refuses a second run that asks again. With an older
  Argus in ARGUS_BEFORE that one asks first, which replaces
  `answers-test.ts`.
  
  `upgrade-test` goes: it proved the step from the TypeScript Argus, which
  people left with 0.8.
  
  * docs(argus): describe the viewer and the recordings as they are now
  
  The guide named the recorder, the reference scripts and the bundler,
  which are gone. It says how to change the page, that recordings are never
  written again, and what to compare instead after a change.
  
  * test(ariadne): drop the mode that ran the TypeScript code beside Blood
  
  With ARIADNE_REFERENCE set, the tests of ariadne ran the TypeScript code
  too and wrote the recordings anew. The scripts behind that variable are
  deleted, so the mode could never run again. The recordings stay as they
  are, and every test reads all of its entries as before.
  
  - `testing/recording_tests.blood` only reads: `is_live`, the reference
    command and the writing are gone.
  - The cases that only a recording run compared are gone, with their
    seeds, limits, titles and generators, and ARIADNE_ROUNDS with them.
  - The tests of locks, leases, records and refreshes race the helper of
    this package alone. The two that let both versions take turns keep the
    part that ran without the variable, under names that say what it is.
  - Comments and the guides below `src/` no longer name deleted scripts.
  
  No test is deleted.
  
  * refactor(tools): install the packed packages without Bun
  
  The install test becomes a shell script with a registry in plain Node, which
  every machine with npm has. The registry, the fixture for npm and the terminal
  stand in files of their own, because the upgrade tests need the same.
  
  Installing the packages with Bun is no longer tested.
  
  * refactor(tools): turn the release and size programs into shell scripts
  
  The plan and the check of the release binaries, the reservation of an npm
  name and the limit on file sizes no longer need Bun. They refuse what the
  TypeScript programs refused, with the same words, and give the workflows the
  same outputs. The limit of 1000 lines now covers Blood, shell and JavaScript
  files; generated files are left out.
  
  `sh tools/scripts/test.sh` runs their tests, each in a home of its own.
  
  * build!: install, check and release without Bun and Biome
  
  The root package holds only the released ari, argus and sis and lefthook, and
  `npm ci` installs them from a lock file. Nothing in the repository is written
  in TypeScript any more, so its compiler, its linter and its runtime only cost
  time in every job.
  
  The checks that the ruleset of develop requires keep their names and get work
  of their own: Lint runs `blood lint` and the limit on file sizes, Type Check
  runs `blood check`, Test runs the tests of the tools and of the report of
  argus. The Blood job no longer repeats them. The job Linux Tests is gone.
  
  Ariadne Verify builds the Blood ariadne of the base commit and fails when the
  base has none. The workflows start sis from node_modules/.bin, since npx would
  hand its settings to the npm that sis starts.
  
  The tests of the workflows, the installer of Blood and the packaging are shell
  scripts that run the scripts of the workflow steps in a fixture.
  
  * chore: ask argus only the questions that concern Blood
  
  No file is left that the questions about TypeScript could match. The 15
  questions that stay plan exactly what they planned before for every Blood
  file; `old/legacy` keeps the others.
  
  * docs(tools): describe the tools and workflows as they are now
  
  The guides of tools/ and .github/ name the shell programs, the work of each
  required check and the settings outside the repository, and leave out what
  only concerned TypeScript, Bun and Biome. Tests check the links of every
  document, the commands that the guides must name, and that `npm ci` installed
  the pinned programs.
  
  * test(hydra,ariadne): update between native versions with npm only
  
  The upgrade tests started from the TypeScript programs and needed Bun. Now
  hydra is updated while its supervisor runs a job from the definition that
  `hydra service install` wrote, and ariadne updates itself with `ari update
  --apply` at a terminal, which renews the installation for a user.
  
  * docs(hydra): drop the recorder and Bun from the guide
  
  The recordings can no longer be made again, so the guide says how a wanted
  difference is tested instead.
  
  * docs(ariadne): describe the recordings and tables as fixed
  
  Nothing can record the answers of the TypeScript Ariadne again, and the script
  that wrote the Unicode tables needs the engine of Bun: the perl of macOS knows
  Unicode 13, the tables hold 17. The guide says where the tables came from and how
  a wanted difference is tested.
  
  * test(tools): plan the argus questions over code that argus can read
  
  * ci: test the tools on Linux too, where the release plans its binaries
  
  * docs: name the scripts that replaced the TypeScript ones
  
  * test(sisyphus): run the scripts of generated workflows without Bun on the machine
  
  * test(ariadne): do not let a shell outlive the child that a signal ended
  
  A signal reaches the processes of a group one after another. When it ended
  `sleep` first, the shell of a stand-in went on and ended with 0, so a test
  failed now and then although ari had stopped the program. The stand-ins end
  by the same signal now, and one that nobody stops still ends with 0.
  
  * fix(tools): install the pinned Blood toolchain without a variable
  
  The setup in the README stopped at its first command, because the installer took the version from BLOOD_VERSION only. It now reads the pin of workspace.blood when nobody names a version.
  
  * docs: say in comments what the code does, not which TypeScript file it came from
  
  The files are gone from this branch. Only comments change.
  
  * docs: take the names of former files and functions off the comments
  
  About 2,300 comments named the TypeScript file or function that a piece of code came from. They now say what the code does, or are gone where the name and the signature say it. Only comments change.
  
  * docs: write the READMEs and guides for the native programs
  
  Each README now installs, starts and explains its tool on a page or two, and links to guides for the rest. The references of atlas and argus have files of their own, lists of changes between versions stand in the upgrade guides, and the guides for contributors no longer describe the TypeScript code. Commands and quick starts were run with the built programs.
  
  * docs: say what the last comments about former functions meant
  
  * docs(ariadne): split the README into guides
  
  The README is 157 lines instead of 524. Setup, tasks, memory and unattended runs have guides of their own, and the guide for contributors names what stands in the tree today. The rule that ari waits and changes files through its platform/ only is tested again: its test was TypeScript and went with the rest.
  
  * build: lock the released tools that work on this repository
  
  argus 0.10.0, ariadne 0.19.0 and sisyphus 0.19.0 are native programs, so npm ci is all that a checkout needs.
  
  * chore(ari): finish the task that removes the TypeScript code
  
  * test(tools): give a step under test a pipe for its stderr
  
  On Linux tee /dev/stderr opens the file behind stderr again and empties it, so the message of a failed release build was lost in the test. GitHub reads a step through pipes, and so does the test now.
  </details>

</details>

## 2026-12-28 - @r5n/argus@0.10.0, @r5n/ariadne@0.19.0, @r5n/atlas@0.11.0, @r5n/cli-core@0.8.9, @r5n/hydra@3.1.0, @r5n/sisyphus@0.19.0, @r5n/tools@0.15.0

**Packages**
- ✨ `@r5n/argus` 0.9.0 → 0.10.0
- ✨ `@r5n/ariadne` 0.18.2 → 0.19.0
- ✨ `@r5n/atlas` 0.10.2 → 0.11.0
- 📦 `@r5n/cli-core` 0.8.8 → 0.8.9
- ✨ `@r5n/hydra` 3.0.2 → 3.1.0
- ✨ `@r5n/sisyphus` 0.18.2 → 0.19.0
- ✨ `@r5n/tools` 0.14.0 → 0.15.0

### 🪨 Features
**Packages:** `@r5n/argus` · `@r5n/ariadne` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (2)</summary>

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
- [`576da4f`](https://github.com/r5n-labs/clis/commit/576da4f) feat(argus): ask the questions about Blood out of the box (#272)
  <details>
  <summary>Details</summary>

  The eleven questions about Blood code came with argus 0.9.0, but only `argus config preset blood` turned them on. `argus init` asked a Blood project one general question, and `--preset all` left them out.
  
  - `argus init`, with every preset, adds the eleven questions when a review of the project covers Blood code. One line says so and names how to take each out again; `--json` has that line as `note`.
  - `argus config preset all` follows the same rule and adds only the questions that are missing, so one that was changed by hand stays.
  - An existing configuration asks nothing new and costs nothing new. `argus run --dry-run` names `argus config preset blood` when Blood code is reviewed and none of the questions is configured.
  - Without Blood code the written configuration is byte for byte that of 0.9.0. `.blood` files that `exclude` covers do not count.
  - When a directory cannot be read, `init` still writes the configuration and says that it could not look.
  
  Tried with the built program in three small projects: with Blood code (11 questions, 10 checks planned for one file), without any, and with Blood code only below `node_modules`. No decision model was called.
  </details>

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/argus` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

- [`a838283`](https://github.com/r5n-labs/clis/commit/a838283) fix(launchers): refuse an empty program file (#274)
  <details>
  <summary>Details</summary>

  An interrupted installation can leave an empty program file. Some shells run an empty executable as a script that succeeds, so `atlas`, `sis`, `hydra` and `argus` did nothing and ended with 0.
  
  - The four launchers take an empty program file for a missing one: they look further up, and otherwise say that the platform package is not installed, and end with 1.
  - The launcher test has both cases, an empty program alone and an empty one below a whole one, and gives every program that it starts a home of its own.
  
  All four launcher tests and `blood-packaging.test.ts` pass on macOS, with sh and with dash; Linux runs in CI. Each of the three rules was broken on purpose once, and the tests noticed.
  </details>

</details>

### 🪨 Tests
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`d5104ea`](https://github.com/r5n-labs/clis/commit/d5104ea) test(hydra): compare the whole log of the supervisor that takes over (#273)
  <details>
  <summary>Details</summary>

  The test of a killed supervisor failed once on Linux arm64 with nothing wrong in hydra. It searched the log of the next supervisor for `r-1`, the name of its runner, but the first line of that log names the home. A temporary directory is called `.blood-tmp-<process number>-<random number>`, both in base 36, so about one run in 136 has `r-1` in its path.
  
  - The test compares every line of the log now, and prints the log when it differs. One extra line about a runner still fails it.
  - The log of the supervisor before is removed first. Both write to one file, so a test could take the line of the old one for the start of the new one and send its signal too early.
  
  Brought about on purpose in a directory whose name holds `r-1`: the old check fails there exactly as in CI, and the new one passes. A slow `ps` and a clock that jumps ahead start no second runner. Only the test changes. All 12 `supervise:` tests pass here; the whole suite runs in CI.
  </details>

</details>

### 🪨 CI
**Packages:** `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

## 2026-12-27 - @r5n/argus@0.9.0, @r5n/ariadne@0.18.2, @r5n/cli-core@0.8.8, @r5n/tools@0.14.0

**Packages**
- ✨ `@r5n/argus` 0.8.0 → 0.9.0
- 🐛 `@r5n/ariadne` 0.18.1 → 0.18.2
- 📦 `@r5n/cli-core` 0.8.7 → 0.8.8
- ✨ `@r5n/tools` 0.13.0 → 0.14.0

### 🪨 Features
**Packages:** `@r5n/argus` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Build
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`e0b1bbb`](https://github.com/r5n-labs/clis/commit/e0b1bbb) build(deps): use argus 0.8.0 and sisyphus 0.18.2 (#266)
  <details>
  <summary>Details</summary>

  The repository releases with its own sisyphus and reviews with its own argus.
  Both pins still named the last TypeScript versions. From here on the native
  sisyphus cuts and publishes the releases.
  
  Both versions of sisyphus cut the release of #260 again with the same files,
  and plan the same publication. Both versions of argus plan the same review. The
  test of ari review with a real argus starts the program itself instead of a
  script in Bun.
  </details>

</details>

## 2026-12-27 - @r5n/argus@0.8.0, @r5n/ariadne@0.18.1, @r5n/atlas@0.10.2, @r5n/cli-core@0.8.7, @r5n/hydra@3.0.2, @r5n/sisyphus@0.18.2, @r5n/tools@0.13.0

**Packages**
- ✨ `@r5n/argus` 0.7.6 → 0.8.0
- 🐛 `@r5n/ariadne` 0.18.0 → 0.18.1
- 🐛 `@r5n/atlas` 0.10.1 → 0.10.2
- 🐛 `@r5n/cli-core` 0.8.6 → 0.8.7
- 🐛 `@r5n/hydra` 3.0.1 → 3.0.2
- 🐛 `@r5n/sisyphus` 0.18.1 → 0.18.2
- ✨ `@r5n/tools` 0.12.0 → 0.13.0

### 🪨 Features
**Packages:** `@r5n/argus` · `@r5n/tools`

<details>
<summary>Commits (2)</summary>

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

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/argus` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/ariadne` · `@r5n/cli-core`

<details>
<summary>Commits (5)</summary>

- [`60cd3a5`](https://github.com/r5n-labs/clis/commit/60cd3a5) fix(clikit): show long questions and answers in full (#264)
  <details>
  <summary>Details</summary>

  The prompts cut a path or an address wider than the terminal, a low terminal
  cut the question, and the line that stays after the answer could hide the
  answer itself. Long words wrap now, a question that does not fit the height
  is printed once above the frame, and the question and the answer stay in
  full.
  
  A message can have rows of its own with the new field multiline. It is off
  by default, because messages can hold names of files, and a line break in
  such a name must not draw a row.
  </details>
- [`d231f3f`](https://github.com/r5n-labs/clis/commit/d231f3f) fix(ariadne): show the keys of a question below it (#263)
  <details>
  <summary>Details</summary>

  ari approve printed the keys of a question above it, so they read as the end
  of the question before, and the later lines of a long question fell out of
  the frame. The keys now stand below their question while it is open, and
  every line stays inside the frame.
  
  The list of decisions starts with those that can be recorded as they are.
  Those that need a typed answer or reason come last and say so in their hint.
  </details>
- [`d3e2543`](https://github.com/r5n-labs/clis/commit/d3e2543) fix(ariadne): accept only a full commit hash as the base of a task (#259)
  <details>
  <summary>Details</summary>

  A task record names the commit its task started from, and ari hands that
  value to git as a revision. The reader took any string:
  
  - With --output=<path>, git diff emptied or created the file at that path
    and printed nothing, so ari scope, ari check and ari done found no change
    outside the scope. ari verify refused it.
  - With HEAD, a change outside the scope disappeared from all four as soon as
    it was committed, and ari verify passed.
  
  The reader now accepts only null or a full commit hash of 40 or 64
  lower-case hex digits, which is all that ari ever writes. Every command
  reads records through this one place, so all of them refuse such a record
  with the usual hint to restore it from git.
  </details>
- [`120f508`](https://github.com/r5n-labs/clis/commit/120f508) fix(ariadne): end the reading of a brace sequence with numbers too large to count (#258)
  <details>
  <summary>Details</summary>

  The shell hook never answered for a command with a brace sequence between
  numbers above 2^53. A number of that size plus one is the same number, so
  the loop went on and gathered words. The hook's own limit of 20 seconds
  could not fire, because the loop never gave way.
  
  Claude Code stops the command when the hook runs out of time, so there it is
  a hang of 30 seconds. An agent whose hooks fail open would run the command
  unchecked.
  
  Such a sequence now stays as written, and the other braces in the word are
  still read.
  </details>
- [`181e94a`](https://github.com/r5n-labs/clis/commit/181e94a) fix(ariadne): hide the whole copy of a local note when a hidden character splits an accent (#257)
  <details>
  <summary>Details</summary>

  ari hides copies of local notes in texts that get committed. With a
  zero-width character between a letter and its accent somewhere before the
  copy, the hidden part moved to the left and the end of the note stayed
  readable.
  
  The text was folded twice, and the second fold could be shorter than the
  first. Folding now ends with a normalisation, so doing it twice changes
  nothing.
  </details>

</details>

### 🪨 Documentation
**Packages:** `@r5n/argus` · `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`9bbb8e2`](https://github.com/r5n-labs/clis/commit/9bbb8e2) docs(ariadne): link the Argus guides where they will stay (#254)
  <details>
  <summary>Details</summary>

  Prepares ariadne for the native argus, which removes packages/argus. It
  comes separately, so that the switch does not change the version of ariadne.
  
  - The guide for ariadne moves to argus/docs/ariadne.md, and the links in the
    documents of ariadne follow.
  - The tests with the real argus use the version that the repository installs
    once packages/argus is gone. They pass in both states.
  </details>

</details>

### 🪨 Build
**Packages:** `@r5n/argus` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

## 2026-12-26 - @r5n/argus@0.7.6, @r5n/ariadne@0.18.0, @r5n/atlas@0.10.1, @r5n/cli-core@0.8.6, @r5n/hydra@3.0.1, @r5n/sisyphus@0.18.1, @r5n/tools@0.12.0

**Packages**
- 📦 `@r5n/argus` 0.7.5 → 0.7.6
- ✨ `@r5n/ariadne` 0.17.1 → 0.18.0
- 🐛 `@r5n/atlas` 0.10.0 → 0.10.1
- 📦 `@r5n/cli-core` 0.8.5 → 0.8.6
- 🐛 `@r5n/hydra` 3.0.0 → 3.0.1
- 🐛 `@r5n/sisyphus` 0.18.0 → 0.18.1
- ✨ `@r5n/tools` 0.11.0 → 0.12.0

### 🪨 Features
**Packages:** `@r5n/tools` · `@r5n/ariadne`

<details>
<summary>Commits (2)</summary>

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

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/sisyphus` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/tools`

<details>
<summary>Commits (3)</summary>

- [`cf57951`](https://github.com/r5n-labs/clis/commit/cf57951) fix(sisyphus): read extended groups in glob patterns (#253)
  <details>
  <summary>Details</summary>

  The native sisyphus 0.18.0 does not know the extended groups of glob
  patterns, such as `@(..)`, `!(..)` and `+(..)`, and says nothing about them:
  
  - With `"!packages/@(skip)"` in `workspaces`, the excluded package stays in
    the list.
  - With `"packages/!(skip)"`, no package is found.
  
  Both give the result of 0.17 again. The same matcher serves `ignore` and the
  build outputs, so they are fixed too.
  
  Checks:
  - Regression tests for both cases, which fail on 0.18.0.
  - 204,000 random workspace lists give the same packages as the scanner of
    0.17. 1.02 million pairs of pattern and path with extended groups agree
    with `Bun.Glob`.
  - 522 sisyphus tests pass.
  </details>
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

</details>

### 🪨 Tests
**Packages:** `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

## 2026-12-26 - @r5n/argus@0.7.5, @r5n/ariadne@0.17.1, @r5n/atlas@0.10.0, @r5n/cli-core@0.8.5, @r5n/hydra@3.0.0, @r5n/sisyphus@0.18.0, @r5n/tools@0.11.0

**Packages**
- 📦 `@r5n/argus` 0.7.4 → 0.7.5
- 📦 `@r5n/ariadne` 0.17.0 → 0.17.1
- ✨ `@r5n/atlas` 0.9.1 → 0.10.0
- 📦 `@r5n/cli-core` 0.8.4 → 0.8.5
- 🚨 `@r5n/hydra` 2.1.4 → 3.0.0
- ✨ `@r5n/sisyphus` 0.17.1 → 0.18.0
- ✨ `@r5n/tools` 0.10.0 → 0.11.0

### 🪨 Breaking changes
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`0ba1bc8`](https://github.com/r5n-labs/clis/commit/0ba1bc8) feat(hydra)!: rewrite hydra in Blood and release it as native binaries (#246)
  <details>
  <summary>Details</summary>

  Rewrite hydra, the self-hosted runner manager, in Blood at the repository
  root, retire the TypeScript packages/hydra and declare the Blood version as a
  release unit, as #212 and #245 did for sisyphus. The next release publishes
  @r5n/hydra as a small launcher with one binary package each for macOS arm64,
  Linux x64 and Linux arm64.
  
  Commands, tags, messages and JSON documents stay the same, and a home that
  hydra 2 created keeps working. hydra/docs/changes-from-ts.md lists every
  deliberate difference. A runner archive is now unpacked only when it has the
  SHA-256 that GitHub lists for it, and Linux arm64 gets the arm64 runner.
  
  BREAKING CHANGE: Intel Macs and musl-based Linux such as Alpine have no native binary and stay on @r5n/hydra 2. An installed service has to be renewed once with "hydra service install"; until then dist/cli.js keeps it running. A GitHub App login needs openssl and curl on PATH, and text output has no colours.
  </details>

</details>

### 🪨 Smaller changes that came with the Blood hydra
**Packages:** `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (2)</summary>

#### Documentation

- [`0ba1bc8`](https://github.com/r5n-labs/clis/commit/0ba1bc8) docs(sisyphus): mend two workflow links and a swallowed heading (#246)
  <details>
  <summary>Details</summary>

  The guide moved up one directory with #245, so its links to the release
  workflows had one ".." too many, and the heading "Pull request flow" had
  been part of the paragraph before it.
  </details>

#### Build

- [`0ba1bc8`](https://github.com/r5n-labs/clis/commit/0ba1bc8) build(tools): let a launcher package ship a file below its own directory (#246)
  <details>
  <summary>Details</summary>

  The launcher package of hydra ships dist/cli.js for services that hydra 2
  installed.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/sisyphus` · `@r5n/tools` · `@r5n/atlas`

<details>
<summary>Commits (2)</summary>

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

</details>

## 2026-12-25 - @r5n/argus@0.7.4, @r5n/ariadne@0.17.0, @r5n/atlas@0.9.1, @r5n/cli-core@0.8.4, @r5n/hydra@2.1.4, @r5n/sisyphus@0.17.1, @r5n/tools@0.10.0

**Packages**
- 📦 `@r5n/argus` 0.7.3 → 0.7.4
- ✨ `@r5n/ariadne` 0.16.0 → 0.17.0
- 🐛 `@r5n/atlas` 0.9.0 → 0.9.1
- 📦 `@r5n/cli-core` 0.8.3 → 0.8.4
- 📦 `@r5n/hydra` 2.1.3 → 2.1.4
- 📦 `@r5n/sisyphus` 0.17.0 → 0.17.1
- ✨ `@r5n/tools` 0.9.0 → 0.10.0

### 🪨 Features
**Packages:** `@r5n/ariadne` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`54137fe`](https://github.com/r5n-labs/clis/commit/54137fe) fix(ariadne): keep the pre-push verify off every task the base branch holds (#243)
  <details>
  <summary>Details</summary>

  * fix(ariadne): keep the pre-push verify off every task the base branch holds
  
  Plain ari verify still judged a done task that one squash on the base
  branch had started and finished. A squash that changed a path outside
  every scope therefore stopped the push of each branch that merged the
  base branch, and nothing on such a branch could fix it. #238 is one: its
  own pull request passed ari verify --base, and every merge of develop has
  failed the hook since.
  
  Leave out each done task that the merged side holds unchanged, as the hook
  already does for unfinished ones. The task is judged again once the branch
  changes its record or contract, and --base and --all judge as before.
  
  * test(ariadne): check merged signers on a task that the branch changed
  
  The pre-push verify leaves out a task that the merged side holds unchanged, so the test selected nothing. It now changes the task's record on the branch first, and pins that the unchanged task is left out.
  
  * chore(ari): close the task that adapts the signers test
  </details>

</details>

### 🪨 Refactoring
**Packages:** `@r5n/atlas` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Documentation
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`f61303f`](https://github.com/r5n-labs/clis/commit/f61303f) docs(ariadne): say that revoking trust asks a y/N question (#237)
  <details>
  <summary>Details</summary>

  SECURITY.md and the README still told a person to type `revoke`, which
  0.15.0 replaced by a y/N question: typing the word cancels and keeps the
  trust record, so a reader of the security policy would not have revoked
  anything. The review of the finished task found both sentences.
  
  Close the task that introduced the question.
  </details>

</details>

### 🪨 Build
**Packages:** `@r5n/atlas` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

## 2026-12-24 - @r5n/ariadne@0.16.0

**Packages**
- ✨ `@r5n/ariadne` 0.15.0 → 0.16.0

### 🪨 Features
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`4708893`](https://github.com/r5n-labs/clis/commit/4708893) feat(ariadne): lay out the decision screen so it reads at a glance (#233)
  <details>
  <summary>Details</summary>

  * feat(ariadne): lay out the decision screen so it reads at a glance
  
  `ari approve` printed its summary, the whole question of a blocked task
  and the prompt as one block in one colour. The task id appeared up to
  four times, and the terminal cut long lines in the middle of a word, so
  a person could not see what they were deciding.
  
  Show a heading that names the decision, the task's title and id once,
  one labelled row per fact, and a short question. Text wraps at words
  within the terminal's width and stays to the right of the labels, so
  text from a task cannot pass for the question. The result is one line
  with a tick and its details below.
  
  How the command confirms and its JSON documents are unchanged.
  
  * fix(ariadne): say why an answer to the run is not a decision
  
  Keep the wording that run-resume.test.ts pins for the answer to a question
  that the run itself asked.
  </details>

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`84b5751`](https://github.com/r5n-labs/clis/commit/84b5751) fix(ariadne): keep the pre-push verify off tasks that a merged base branch finished (#235)
  <details>
  <summary>Details</summary>

  * fix(ariadne): keep the pre-push verify off tasks that a merged base branch finished
  
  A branch that merged develop could not be pushed once develop held a squash
  that finished a task of an earlier squash. Plain ari verify gave that task
  a window over everything develop gained between the two squashes, and failed
  the other task of the finishing squash for the first task's paths.
  
  Leave out a done task whose start and finish are different commits of the
  merged side when the merge brought it in unchanged, as verify already does
  for an unfinished one, and count the scope of every task that a pushed
  squash finishes, wherever that task started. ari verify --base and --all
  judge both tasks as before.
  
  * chore(ari): close the pre-push hook task
  </details>

</details>

## 2026-12-24 - @r5n/argus@0.7.3, @r5n/ariadne@0.15.0, @r5n/atlas@0.9.0, @r5n/cli-core@0.8.3, @r5n/hydra@2.1.3, @r5n/sisyphus@0.17.0, @r5n/tools@0.9.0

**Packages**
- 📦 `@r5n/argus` 0.7.2 → 0.7.3
- ✨ `@r5n/ariadne` 0.14.0 → 0.15.0
- ✨ `@r5n/atlas` 0.8.3 → 0.9.0
- 🐛 `@r5n/cli-core` 0.8.2 → 0.8.3
- 🐛 `@r5n/hydra` 2.1.2 → 2.1.3
- ✨ `@r5n/sisyphus` 0.16.3 → 0.17.0
- ✨ `@r5n/tools` 0.8.0 → 0.9.0

### 🪨 Breaking changes
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`1d9acd9`](https://github.com/r5n-labs/clis/commit/1d9acd9) fix(ariadne)!: keep the sleep pass out of ari done and decay only on measured use (#223)
  <details>
  <summary>Details</summary>

  'ari done' and the stages that an attended 'ari run' settles no longer
  run the sleep pass, so recording a task never rewrites committed
  knowledge. The pass runs from 'ari memory --sleep', the pre-compact hook
  and the stop hook with knowledge.sleepOnStop. Decay counts only done
  tasks that built a context pack, and so does the --apply rehearsal.
  
  The due signal gains the reason 'stale', the entries that the pass's
  deduplication and decay would archive, so the hooks, 'ari doctor',
  --if-due and the install resume still act on duplicates and decay.
  
  BREAKING CHANGE: the 'ari done --json' result no longer has a 'sleep'
  key; run 'ari memory --sleep --json' for the pass report.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/atlas` · `@r5n/tools` · `@r5n/ariadne` · `@r5n/sisyphus`

<details>
<summary>Commits (3)</summary>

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
- [`3b4b8b7`](https://github.com/r5n-labs/clis/commit/3b4b8b7) feat(ariadne): confirm person decisions with y/N instead of a typed task id (#222)
  <details>
  <summary>Details</summary>

  * feat(ariadne): confirm person decisions with y/N instead of a typed task id
  
  Every person decision of ari approve (a stage approval, --answer,
  --contract and --config --revoke) made the person type the task id, or
  revoke, back before it recorded anything. Task ids are long slugs, so
  the owner retyped one for every stage of every task.
  
  The typed id guarded nothing that the other steps leave open: an agent
  without a terminal is stopped by ApproveNeedsTerminal before the
  question, one inside a run by InsideRun, one with ari's hooks by the
  shell hook, and one that fakes a terminal reads the id from its own
  command line and types it as easily as y.
  
  The question is now one line that names the decision and the task and
  ends in [y/N]. ari reads one key press, in raw mode on a real terminal,
  and records only for y or Y; any other key, a pasted text and the end
  of input cancel with exit 0 and record nothing. The terminal rule, the
  re-read after the question, signing, the hooks and the absence of any
  skip stay as they were, and --json still keeps the question on stderr.
  The docs and SECURITY.md describe the question and why the id went.
  
  * fix(ariadne): discard keys pressed before the approve question appears
  
  Review of this branch found that ari approve started to read keys before
  it wrote its question, so a y that was already in the terminal's buffer
  recorded the decision unread: a key pressed while ari started, or the
  second tap of a double press when two decisions follow each other. On a
  real terminal ari now turns raw mode on, drops what is queued and only
  then shows the question and listens.
  
  A signal that ended ari while the question waited also left the terminal
  in raw mode, without echo or Ctrl-C. The restore is now registered with
  onInterrupt, so SIGHUP, SIGINT and SIGTERM give the mode back.
  
  The knowledge note on the test helpers described the typed confirmation;
  a new one replaces it.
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

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/cli-core` · `@r5n/ariadne` · `@r5n/tools`

<details>
<summary>Commits (6)</summary>

- [`e8121c6`](https://github.com/r5n-labs/clis/commit/e8121c6) fix(core): save configs on Linux while another process replaces the file (#232)
  <details>
  <summary>Details</summary>

  ConfigManager resolved the save path with realpathSync before it took the
  lock. On Linux, Bun opens the file and then looks up the open file's name,
  so the call throws ENOENT when another process replaces the file by rename
  in between, although the path exists the whole time. A process that saved a
  config at the same moment as another one could fail with a ConfigError and
  lose its change; in a loop of eight concurrent writers about 3% of the
  rounds did.
  
  Resolve the path with followLinks alone, which walks it with lstat and
  readlink and never opens the file. The concurrent-writers test now shows
  the stderr of a writer that fails.
  </details>
- [`a19a1d2`](https://github.com/r5n-labs/clis/commit/a19a1d2) fix(ariadne): judge a pushed squash that left a task unfinished (#229)
  <details>
  <summary>Details</summary>

  * fix(ariadne): judge a pushed squash that left a task unfinished
  
  The pre-push hook refused to push a branch that merged develop after
  #213 landed as a squash that started five tasks and finished four.
  Plain ari verify counted only the done tasks of a squash as companions,
  so the blocked task's files fell outside the union of their scopes and
  every finished task failed its scope gate. The blocked task itself was
  selected because local mode's fork is the merge base of the pushed
  boundary commits, so every record the merge brought in counted as
  changed, and its window blamed it for the companions' and the branch's
  own work.
  
  A squash's companions are now every task that it starts, done or not,
  and the attested text says how many it started and finished when they
  differ. Plain ari verify leaves out an unfinished task, other than the
  active one, whose record and contract a merged boundary commit holds as
  HEAD does, that the branch's own pushed commit holds as HEAD or the fork
  does, and that no boundary commit holds done, as --base leaves it out
  once its ref holds that version. A task's own out-of-scope work, the
  branch's own pushed tasks and a reopened task whose done version is a
  boundary commit still fail.
  
  * fix(ariadne): lend an unfinished task's scope only to a pushed squash
  
  Review of this branch found that companionScopes counted a task that a
  commit starts and leaves unfinished in every mode, so CI's ari verify
  --base and --all passed a finished task's out-of-scope paths and locked
  path changes as soon as any task started in the same commit had a scope
  that covered them. Before this branch such a companion had to be done.
  
  companionScopes now counts an unfinished companion only when
  isPushedSquash holds: a squash that a pushed boundary commit holds under
  the pre-push hook, the case this branch set out to fix, whose pull
  request CI already judged. Every other commit counts only the tasks it
  finishes, as before. Regression tests pin --base, --all and an unpushed
  plain ari verify over one commit that finishes a docs task and starts an
  active source task with a wider scope; each passed wrongly before.
  </details>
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

</details>

### 🪨 Tests
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`a198a4f`](https://github.com/r5n-labs/clis/commit/a198a4f) test(ariadne): publish the copied lease by rename in the takeover test (#231)
  <details>
  <summary>Details</summary>

  The agent of the takeover test copied the lease with cp, and the test read
  the copy as soon as the file existed. cp creates its target empty and
  fills it afterwards, so under load the test read an empty file and failed
  with "JSON Parse error: Unexpected EOF". The agent now copies to another
  name and renames, so the file that the test waits for is always complete.
  </details>

</details>

### 🪨 CI
**Packages:** `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Chores
**Packages:** `@r5n/ariadne` · `@r5n/cli-core` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

## 2026-12-23 - @r5n/argus@0.7.2, @r5n/ariadne@0.14.0, @r5n/atlas@0.8.3, @r5n/cli-core@0.8.2, @r5n/hydra@2.1.2, @r5n/sisyphus@0.16.3, @r5n/tools@0.8.0

**Packages**
- 📦 `@r5n/argus` 0.7.1 → 0.7.2
- ✨ `@r5n/ariadne` 0.13.0 → 0.14.0
- 📦 `@r5n/atlas` 0.8.2 → 0.8.3
- 📦 `@r5n/cli-core` 0.8.1 → 0.8.2
- 📦 `@r5n/hydra` 2.1.1 → 2.1.2
- 🐛 `@r5n/sisyphus` 0.16.2 → 0.16.3
- ✨ `@r5n/tools` 0.7.0 → 0.8.0

### 🪨 Features
**Packages:** `@r5n/ariadne` · `@r5n/tools`

<details>
<summary>Commits (3)</summary>

- [`b54afac`](https://github.com/r5n-labs/clis/commit/b54afac) feat(ariadne): install ari at user scope with a session-start check and update notices (#210)
  <details>
  <summary>Details</summary>

  * docs(ariadne): record how each agent runs user-level hooks and skills
  
  The user scope of ari registers hooks in each agent's home directory and
  installs a Claude Code skill. Where those files live, how the command
  string runs, whether a user copy and a project copy are de-duplicated,
  whether project hooks need trust, and which channel reaches the person
  were unknown or disputed, and a wrong guess runs ari twice, not at all,
  or breaks a session under a non-POSIX login shell.
  
  The record is taken from each agent's documentation and, where that is
  silent, from its public source at a named commit. It marks what could
  not be confirmed, and it ends with the rules the code follows: the
  guarded session-start command, the sh -c wrapper for Codex, the yield
  rule, Cursor as a host of the Claude user copy, and the verified user
  skill locations. A documentation test pins its structure.
  
  * feat(ariadne): resolve user homes in one place and lock receipt writes
  
  User-scope files live in several agents' home directories, each moved by
  its own variable. One user-paths module now resolves the user home (HOME
  first) and every agent home, so later modules and tests never reach a
  person's real home by reading a variable their own way. The user install
  scope resolves through it.
  
  User receipts sit in one store shared by every terminal and session, and
  an unlocked read-modify-write could drop another writer's key and with it
  the bytes that uninstall restores. writeReceipt now holds core's file
  lock; a test with four concurrent writers loses keys without it.
  
  User hooks will run in every repository a person opens. The governing
  lookup now checks the ancestors for .git and .ari on disk first and
  returns no project before any git process when none holds both, which
  leaves the result unchanged.
  
  The test environment strips the other agent homes and the hook scope
  marker and turns the coming update check off.
  
  * feat(ariadne): render frozen session-start hooks for each agent's home
  
  ari install --scope user will write ari's hooks into each agent's home
  directory. Per the owner's decision, user-level hooks register session
  start only (brief, setup check, update notice); enforcement stays with
  project installs.
  
  Codex trusts a hook by the hash of its entry, so the user entries come
  from a literal table and the test pins their bytes: any change is a
  deliberate bump that people re-review. The command is guarded, so an
  agent whose PATH has no ari passes silently, and Codex gets an sh -c
  wrapper because it runs hooks through the person's login shell. The
  entries carry none of the project-only fields (onFailure, failClosed,
  powershell, autoMemoryEnabled).
  
  install.ts's merge is generalised over a hook set, so the project and
  user entries share one merge that keeps comments and replaces in place,
  while their matchers stay disjoint on a file that holds both scopes.
  Receipts are keyed by the file's absolute path, because two agents both
  keep a settings.json.
  
  * feat(ariadne): let a user-scope session start step aside for project hooks
  
  The user-level session-start hook runs in every repository a person
  opens. Where the repository also registers ari's project hooks, both
  copies would answer and the agent would get the context twice, because
  no agent merges a user handler into a different project handler.
  
  With ARI_HOOK_SCOPE=user the copy now steps aside with the host's plain
  allow answer, and journals nothing, where the repository root registers
  ari for the host (or for Claude Code when the host is Cursor or Copilot)
  and the host loads project hooks there. Codex and Gemini load them only
  in trusted projects, so ari reads Codex's config.toml and Gemini's trust
  variables, settings and folder rules; an untrusted project gets the
  normal session start, and undecided trust steps aside, because a missing
  context is easier to notice than a doubled one.
  
  Cursor runs Claude Code's user copy with its own payload, so a payload
  with workspace_roots or cursor_version makes Cursor the host. In a
  governed repository the copy records the host in ~/.ari/seen.json at most
  once an hour, so a later doctor check can tell an agent that never ran
  the user hooks; a failed write never changes the answer.
  
  Owner decision O9 limits user hooks to session start, so the design's
  fail-open handling of permission events and the cross-repository edit
  case at user scope are dropped.
  
  * chore(ariadne): plan the user-scope install of hooks and skill
  
  The task for 'ari install --scope user' has its contract and its design,
  which the review agent passed. The design covers the hand-off from the
  project install, the guards (a terminal, no unattended run), agent
  selection, the receipted skill for Claude Code and for the agents that
  read ~/.agents/skills, the manifest, the dry run and the check.
  
  Declaring --scope on install necessarily changes two pins in
  install-paths.test.ts, so the contract gained that file after it was
  frozen. A person has to accept the changed contract before the task can
  continue, so the task is blocked on that question.
  
  * feat(ariadne): install the session start hooks and the ari skill at user scope
  
  A person who uses ari in many repositories had to run 'ari install' in
  each one before an agent got the session brief there. 'ari install
  --scope user' now sets ari up once: it registers the frozen session
  start entries in each chosen agent's home, installs a receipted 'ari'
  skill where the spike verified a user location (~/.claude/skills for
  Claude Code, ~/.agents/skills for Codex, Gemini CLI and Copilot CLI),
  and records the result in ~/.ari/user-install.json.
  
  It changes personal files, so it applies only from a terminal and never
  inside an unattended run, while --dry-run and --check stay unattended.
  Project-only flags conflict with the scope, a found Cursor is left out
  beside Claude Code because it runs Claude Code's hooks, a SKILL.md that
  ari did not write is never touched, and a home directory that is itself
  a git repository is warned about. The project install is unchanged
  apart from a scope field in its report.
  
  * feat(ariadne): uninstall the user-scope hooks, skill and manifest
  
  `ari install --scope user` wrote session start hooks, the ari skill and
  a manifest into the home directory, but nothing took them out again, so
  the user install was a one-way door. `ari uninstall --scope user` now
  removes all of it byte for byte from the receipts: hooks rows per agent,
  a user-skill row per skill place and a manifest row that is rewritten
  while part of the install stays and removed with the last part.
  
  The skill decisions come from a survey taken before any target runs,
  and the user-scope preview overlay is keyed by canonical directory, so
  a dry run reports the rows of the real run with linked skill files or a
  linked ~/.gemini. An edited skill, one rewritten without ari's marker,
  and a SKILL.md that ari never wrote stay where they are.
  
  Each row of a real user install now names the command that undoes just
  that piece, and --hooks is accepted at user scope, so only --git-hooks
  is refused there.
  
  * feat(ariadne): check for releases daily and update with ari update
  
  People learn about a new ari only by chance, and an outdated global ari
  answers every hook of every repository. A cached daily check of the npm
  dist-tags now tells them where ari is in use: one Setup line at session
  start in repositories with .ari, a suggestion in bare ari and a doctor
  check. Only session start refreshes the cache, through a detached child
  behind a try-lock, so no session waits for the network; bare ari and
  doctor read the cache alone. ARI_UPDATE_CHECK=0, NO_UPDATE_NOTIFIER, CI,
  unattended runs and ari update --notify off keep it quiet, and the
  registry URL loses any credentials before it is used.
  
  ari never updates itself. ari update --apply, in a terminal only, runs
  the global install of the package manager that installed the running
  ari, from the home directory so a cloned repository's launcher files
  cannot redirect it, then starts the new ari on PATH for its user-scope
  install when one exists, without importing the install code. Tests stay
  offline against a local fake registry and shim package managers.
  
  * fix(ariadne): keep review agents off the update check
  
  A review agent works in a copy that holds .ari, so once user-scope
  hooks exist its session start would refresh the person's update cache
  over the network and hand a reviewer a notice meant for a person. Task
  agents in a run are already quiet through ARI_RUN, which reviewers never
  get, so ari now starts every review agent with ARI_UPDATE_CHECK=0,
  whatever env or inheritEnv it has.
  
  SECURITY.md said that Ariadne opens no network connection of its own,
  which the update check made false. It now describes the dist-tags
  request, what it carries, when it runs, who never sends it and which
  switches stop the automatic check or every request.
  
  * feat(ariadne): check ari's setup from files at session start, in ari and in doctor
  
  Owner decision O9 keeps ari's user hooks to the session start, which
  should carry a setup self-check. Until now nothing told an agent or a
  person that ari's own setup had drifted: user hooks or a user skill that
  the manifest lists but that are missing or outdated, configured commands
  nobody trusted on this machine, outdated project hooks or AGENTS.md
  block, or half-installed git hooks.
  
  services/setup-check holds one ordered list of probes that read files
  only, under a capped reader that records what it could not read. A
  session start in a governed repository, outside an unattended run, gives
  the model one Setup line naming the first problem and the command that
  clears it; Claude Code, Codex and Gemini also show the person a
  systemMessage notice, at most once a day per notice as
  ~/.ari/notices.json records, and never for a payload with Cursor's or
  Copilot's fields. Bare ari names the first user problem before the
  project rows, and doctor gains a user setup check that never calls the
  setup in place when a file could not be read. A problem is reported only
  where its command can clear it, and the user command names the
  manifest's agents so that one run repairs them all.
  
  The update notice, built on another branch, joins as the last probe of
  the same list and so reaches all three surfaces without further wiring.
  
  * feat(ariadne): keep the user-scope commands and ~/.ari with people
  
  Owner decision O9 keeps enforcement with project installs, and the
  user-scope commands change a person's own files. The user install
  already applied only from a terminal, but the user-scope uninstall
  removed the person's hooks, skills and manifest with --yes from any
  shell, the shell hook stopped a user-scope command only inside a
  repository that ari governs, and nothing stopped an agent from editing
  or deleting ari's receipts, manifest, notices or trust records under
  ~/.ari.
  
  The user-scope uninstall now shares the install's terminal check
  (UserScopeNeedsTerminal) while --dry-run still works anywhere. The
  before-shell hook denies the applying forms of both user-scope commands
  wherever they run, with a reason that names a person and a terminal.
  The new home guard denies agent writes, new directories and removals at
  or under ~/.ari, and removals of a directory that holds it, from the
  editor and the shell, also outside governed repositories. It follows
  links, reads ~, $HOME, sh -c and eval code and glob operands for this
  guard only, so the other shell rules see commands as before, and it
  leaves contracts and designs to the project's rules in a home that is
  itself an ari repository.
  
  The terminal check and the shell rule of 'ari update --apply' join when
  the update branch, which adds that command, is merged.
  
  * feat(ariadne): deliver the update notice through the setup check
  
  After the merge the update notice ran beside the setup check: a session
  start could give the model two Setup lines, the person never saw the
  update notice, bare ari built its own update row and ari update --apply
  looked for the user-scope manifest under a file name of its own.
  
  The newer release now joins the setup check as its last probe, in an
  update scope of its own, so it reaches the model, the person's once-a-day
  notice and bare ari through one path, while doctor keeps its fuller
  ari update check and its user setup check stays user-only. The session
  start still starts the detached refresh, and --apply reads the install's
  own manifest path.
  
  * fix(ariadne): keep ari update --apply with a person in the shell hook
  
  ari update --apply replaces the binary that every hook and gate runs and
  then continues into the user-scope install, so owner decision O10 keeps
  it with a person in a terminal. The command checks for a terminal, but
  an agent shell with a pseudo-terminal, such as a tmux wrapper, passes
  that check, and the shell hook did not deny the command.
  
  The hook now denies it wherever it runs, with its own reason, reading
  the preview flags only after the ari word so that a wrapper's own -d
  does not count; ari update, its previews and --notify stay allowed.
  
  * feat(ariadne): clear the user state in ~/.ari when the last user target goes
  
  The user-scope lane removed only the manifest, and the update lane added
  the update cache, its lock and the updates key beside it, so a full
  user-scope uninstall left the update cache, the notices shown, the
  liveness record and the notify switch behind, which the feature's
  design says should go with the install.
  
  They now go with the manifest, under the same lock, once no user target
  remains; the manifest row's detail names them, a dry run names the
  same, a file that cannot be removed keeps the manifest so the next run
  retries, and the trust records and receipts stay.
  
  * fix(ariadne): close the gaps the review found in the user-scope install
  
  A review of the user-scope install found that ari's own channel could
  work against the person:
  
  - at user scope, a cloned repository's untrusted configuration still
    built the brief and next action, and the setup notice asked the person
    to trust its commands; the copy now answers only fixed rules and one
    fixed line there, and keeps the fault text of an unreadable state out;
  - the user copy's rules claimed a shell hook that only project installs
    provide; they now say that no project hook guards the session, and
    the setup check names the missing project hooks;
  - the docs promised a person where only a terminal is checked;
  - a home directory that is a git repository became a project through
    ari's own ~/.ari; only .ari/config.json makes it one now;
  - the user uninstall left the directories and empty receipt stores it
    created, and kept the user state when the manifest was gone;
  - ~/.ari/seen.json had no reader; doctor now reports when each agent's
    user hooks last ran, and an uncertain step-aside tells the person.
  
  * build(ariadne): raise the bundle size budget to 880 KB
  
  The user-scope install, the update check and the setup check bring the
  ariadne bundle to 857.56 KB, above the 820 KB that #205 set for develop, so
  the build failed on its size budget. 880 KB is the smallest round value that
  fits with about 20 KB of headroom; the startup and memory budgets stay.
  
  * refactor(ariadne): keep the session start out of files that earlier tasks locked
  
  Three done tasks of this branch locked hooks/policy.ts and hooks/types.ts,
  and the setup check and the review fixes later changed both to carry the
  person's notice and the hook scope through the session start. ari verify
  compares a done task's locked files with their state when it started, so
  those tasks failed. The session-start outcome now lives in
  hooks/session-outcome.ts, and both files are back to the locked bytes, with
  no change in behaviour.
  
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
  
  * chore(ariadne): accept the new locked-files commit of keep-the-session-start-out-of-files-that
  
  #208 changed policy.ts and types.ts on develop after 636e4114; pin the state that the develop merge aeb6f8ce brought into this branch
  </details>
- [`66d838b`](https://github.com/r5n-labs/clis/commit/66d838b) feat(ariadne): let a person accept a contract change on a done task (#216)
  <details>
  <summary>Details</summary>

  A done task's checks and invariants are re-run by 'ari verify --base' on
  every later pull request. When later, legitimate work changes what such
  a check pins, the frozen check fails forever, and the only remedies were
  to weaken verify or rewrite history.
  
  'ari approve <id> --contract --reason <text>' now accepts a change of a
  done task's checks, invariants and criteria. It stays a person-only
  decision with a terminal, the typed task id and, under decisions.signing,
  a signature. The task stays done and its record gains one amended event
  with the unchanged gates, lock and test digests. Changing the scope, lock,
  dependencies, pack, title, budget, priority, labels or body is refused
  with a hint to create a follow-up task, as is moving the base.
  
  'ari verify' in local, --base and --all modes judges a done task's checks
  and invariants against the latest accepted contract and re-runs the
  accepted checks, selected with the pack the task finished under. A
  contract changed without an accepted change still fails, as does a
  forged post-finish event that moves the base or names other frozen
  digests.
  </details>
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

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Build
**Packages:** `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`de6cc9b`](https://github.com/r5n-labs/clis/commit/de6cc9b) build(sisyphus): raise the bundle size budget for release units (#214)
  <details>
  <summary>Details</summary>

  The release-unit work in #213 brings the sisyphus bundle to 319.07 KB,
  over the 315 KB budget that #205 set, so its build fails on size alone.
  Raise the budget to 335 KB, which fits that change with room for the next
  small one while keeping growth visible. The startup and RSS budgets stay
  as they are.
  </details>

</details>

## 2026-12-23 - @r5n/argus@0.7.1, @r5n/ariadne@0.13.0, @r5n/atlas@0.8.2, @r5n/cli-core@0.8.1, @r5n/hydra@2.1.1, @r5n/sisyphus@0.16.2, @r5n/tools@0.7.0

**Packages**
- 🐛 `@r5n/argus` 0.7.0 → 0.7.1
- ✨ `@r5n/ariadne` 0.12.1 → 0.13.0
- 🐛 `@r5n/atlas` 0.8.1 → 0.8.2
- 🐛 `@r5n/cli-core` 0.8.0 → 0.8.1
- 🐛 `@r5n/hydra` 2.1.0 → 2.1.1
- 🐛 `@r5n/sisyphus` 0.16.1 → 0.16.2
- ✨ `@r5n/tools` 0.6.0 → 0.7.0

### 🪨 Tests
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`d384514`](https://github.com/r5n-labs/clis/commit/d384514) test(ariadne): wait for the lease before killing a run (#196)
  <details>
  <summary>Details</summary>

  The macOS test job of the 0.12.0 release pull request (#194) failed
  once in run-worktree-cleanup.test.ts: "stops the proven group before
  the task starts afresh" found the first agent's leader still alive
  after the next run.
  
  killedRun() sent SIGKILL to ari run --all as soon as the agent wrote
  its first marker. ari records the agent's group in the lease only after
  the spawn: runTrustedProcess computes the pid, process group and start
  token, which on macOS runs ps synchronously, and only then calls
  onSpawn, which writes the lease. A kill inside that window leaves a
  lease without an agent, so recovery cannot prove the group and by
  design leaves it running while the task starts afresh. A slow ps
  stand-in on the spawned ari's PATH makes the test fail on every run of
  the base code, and pass once the kill waits for the record.
  
  Every test that kills a run, a worker or a person's run with SIGKILL
  while its agent runs, and then relies on the recorded group, now waits
  through one shared helper until the lease records the group's pid,
  process group and start token. An agent that kills its own run, or
  breaks its lease, waits in its script the same way. When the record
  never appears, the helper names the lease and the group and stops the
  processes it was given, so a failed wait leaves nothing running. No
  assertion, timeout or poll budget is loosened, and no product code
  changes.
  
  The design and the reference now say that a run killed between starting
  an agent and recording its group leaves a group that no lease names,
  which recovery neither stops nor reports. Closing that window in the
  product is left as a follow-up.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/ariadne` · `@r5n/tools`

<details>
<summary>Commits (2)</summary>

- [`4d22554`](https://github.com/r5n-labs/clis/commit/4d22554) feat(ariadne): supersede a knowledge entry in the note that corrects it (#203)
  <details>
  <summary>Details</summary>

  An agent that learns that a committed knowledge entry was wrong could
  only add a second entry. The stale one stayed active and kept steering
  later sessions beside its correction. Only the sleep pass linked entries
  with supersedes and supersededBy, through a merge that needs a proposal
  file.
  
  ari note --global --supersedes <id> [--force] now writes the correction
  and archives <id> in one command. The new entry carries supersedes:
  [<id>] and the old one supersededBy: <new>, exactly as a sleep merge
  writes them. The new entry inherits the old entry's kind and scope
  unless --kind or --scope is given, so a constraint never quietly turns
  into a fact. Its sources are the active task only, so an imported
  entry's provenance is not carried into the agent's own correction.
  Constraints and decisions need --force, as with --archive and --apply.
  The budget counts the replacement net of the old entry.
  
  The note reads the old entry again under the sleep and knowledge ids
  locks and writes a sleep ledger entry before it changes a file, so
  ari memory --sleep --undo <ledger> reverses both files. The entry is an
  apply without a proposal, so nothing new is stored and older 0.12
  binaries that share the clone still read the ledger and the entries.
  Because the ledger keeps only the new entry's hash, a bare
  --sleep --undo, its dry run and the install resume now skip such an
  entry; only the ledger id that the note prints undoes it.
  
  ari memory <old> --archive [--force] --superseded-by <new> links an
  existing active successor one way and writes no ledger entry;
  --unarchive reverses it. Both new forms refuse with InsideRun inside
  ari run, as the sleep pass stays off task branches. The local tier gets
  no supersede.
  
  The README, the reference, the design and the package guide describe
  the new forms, and the command drift test pins them.
  
  Also in this pull request:
  - chore(ari): mark the stale Bun preload gotcha superseded: the stale Bun preload gotcha is archived as superseded by the entry that corrects it.
  - chore(ari): archive knowledge entries that no recent task used: ari's end-of-task sleep pass archived 20 fact, pattern and gotcha entries that no recent task used.
  </details>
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

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/ariadne` · `@r5n/sisyphus` · `@r5n/tools` · `@r5n/argus` · `@r5n/atlas` · `@r5n/cli-core` · `@r5n/hydra`

<details>
<summary>Commits (4)</summary>

- [`91ccbb4`](https://github.com/r5n-labs/clis/commit/91ccbb4) fix(ariadne): deny with a reason instead of asking a person in agent hooks (#208)
  <details>
  <summary>Details</summary>

  The before-edit and before-shell hooks could answer ask, which Claude
  Code turns into a permission prompt for whoever sits at the keyboard.
  On a loaded machine the owner got one every few seconds. A person
  should never have to answer an agent's tool call: ari now allows it or
  denies it with a reason the agent can act on.
  
  Four places answered ask, and each now denies:
  
  - A decision not ready within the 20-second limit, the most frequent
    source under heavy load, denies with "ari could not check this in
    time; retry the command" (or "retry the edit"). It never allows, so
    the guard does not weaken.
  - A payload without a path or a command inside an ari project denies
    with a reason to retry with the editor tool and a literal path, or to
    retry the command.
  - Rule 3 of the shell hook, an unresolved write that names ari's state
    or a locked file, denies everywhere, not only inside an unattended
    run. Its reasons drop the "ask a person" clause and point to literal
    paths, the editor tool and reading state with ari task --json.
  - The ask kind is removed from HookDecision and the adapters, so no
    adapter can render a permission prompt again.
  
  The timeout is also less likely. A permission hook in one repository
  started git three times: the describing rev-parse, then two more from
  openActiveWorkspace after it. The describing call now also asks for
  --git-path ari and passes the state and common directories on, so the
  hook starts git once (twice in a linked worktree nested in its main
  checkout, down from four). Other callers of openActiveWorkspace are
  unchanged.
  
  The people-only denials keep their reasons, because those actions do
  belong to a person.
  </details>
- [`6f72253`](https://github.com/r5n-labs/clis/commit/6f72253) fix(ariadne): judge a done task's locks in its own window and keep merged base work out of the local verify (#207)
  <details>
  <summary>Details</summary>

  A done task's locked gate compared its locked files with HEAD, or the
  working tree in the pre-push verify, so once a task that locked a glob
  was done, every later task of the branch that changed a file under it
  failed the done task. A done contract cannot be amended, so such a
  branch could never be pushed. A lock promises that the task itself left
  those files unchanged; later changes are judged by the later tasks' own
  scope, locks and coverage. The gate now ends at the task's finishing
  commit in every mode, compares blobs with blobs or working-tree bytes
  with the finishing commit as it checks out, compares from the merge
  base when the commit that stands in for the base is not under the
  finish, and does not count a locked path that a squash companion's
  scope holds. Under --base the exception for paths taken from <ref>
  compares with the <ref> content that the window merged.
  
  The pre-push verify of a branch that merged a pushed base branch put
  its fork at the merge base of the boundary commits, so a task that the
  base branch squash-finished was judged from that old fork and blamed
  for every other base commit in between. A done task whose start and
  finish are one commit that a pushed boundary commit holds is now judged
  over that commit, as --base judges a finish that <ref> holds.
  </details>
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
- [`636e411`](https://github.com/r5n-labs/clis/commit/636e411) fix: close the races and crash windows found by TLA+ model checking (#200)
  <details>
  <summary>Details</summary>

  Model checking the CLIs with TLA+ found 17 races and crash windows across core, sisyphus, hydra, atlas, argus and ariadne. Each fix carries a regression test that fails on the previous behaviour.
  </details>

</details>

### 🪨 Build
**Packages:** `@r5n/ariadne` · `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`38d1392`](https://github.com/r5n-labs/clis/commit/38d1392) build: raise the ariadne and sisyphus size budgets (#205)
  <details>
  <summary>Details</summary>

  #202 and #203 each built within ariadne's 800 KB budget, but together they
  bring the bundle to 800.67 KB, so the Build job on develop fails. The
  stale-release fix in sisyphus adds about 7 KB to a 299.40 KB bundle with a
  300 KB budget. Raise ariadne to 820 KB and sisyphus to 315 KB, which leaves
  room for these changes while keeping growth visible.
  </details>

</details>

### 🪨 CI
**Packages:** `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

## 2026-12-21 - @r5n/ariadne@0.12.1

**Packages**
- 🐛 `@r5n/ariadne` 0.12.0 → 0.12.1

### 🪨 Tests
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`d384514`](https://github.com/r5n-labs/clis/commit/d384514) test(ariadne): wait for the lease before killing a run (#196)
  <details>
  <summary>Details</summary>

  The macOS test job of the 0.12.0 release pull request (#194) failed
  once in run-worktree-cleanup.test.ts: "stops the proven group before
  the task starts afresh" found the first agent's leader still alive
  after the next run.
  
  killedRun() sent SIGKILL to ari run --all as soon as the agent wrote
  its first marker. ari records the agent's group in the lease only after
  the spawn: runTrustedProcess computes the pid, process group and start
  token, which on macOS runs ps synchronously, and only then calls
  onSpawn, which writes the lease. A kill inside that window leaves a
  lease without an agent, so recovery cannot prove the group and by
  design leaves it running while the task starts afresh. A slow ps
  stand-in on the spawned ari's PATH makes the test fail on every run of
  the base code, and pass once the kill waits for the record.
  
  Every test that kills a run, a worker or a person's run with SIGKILL
  while its agent runs, and then relies on the recorded group, now waits
  through one shared helper until the lease records the group's pid,
  process group and start token. An agent that kills its own run, or
  breaks its lease, waits in its script the same way. When the record
  never appears, the helper names the lease and the group and stops the
  processes it was given, so a failed wait leaves nothing running. No
  assertion, timeout or poll budget is loosened, and no product code
  changes.
  
  The design and the reference now say that a run killed between starting
  an agent and recording its group leaves a group that no lease names,
  which recovery neither stops nor reports. Closing that window in the
  product is left as a follow-up.
  </details>

</details>

## 2026-12-20 - @r5n/ariadne@0.12.0

**Packages**
- ✨ `@r5n/ariadne` 0.11.0 → 0.12.0

### 🪨 Features
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`20c7bf5`](https://github.com/r5n-labs/clis/commit/20c7bf5) feat(ariadne): read notes from files, set run setup on install and rerun vanished turns (#192)
  <details>
  <summary>Details</summary>

  ari note took its text only from its arguments, ari install could not write run.setup, and ari uninstall --skills reported one row per agent and removed files through links. ari note now reads --file or --stdin under the same guards as argument text; ari install --run-setup writes run.setup without a shell and never carries trust over; uninstall works per skill directory and never through a link; and ari install warns about an untracked hooks file.
  
  Unattended runs settled a turn whose agent group vanished from the tree it left, so they could integrate a task no agent had finished, and nothing bounded a run that died in every turn. A vanished turn is now resumed with one interrupted turn, a handled interrupt is recorded in the lease, and a task whose driving run keeps dying is blocked after 2 deaths or 3 handled stops in a row. Leases can hold interrupted and interruptedRuns, which ari 0.11 and earlier reject.
  </details>

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`45132f9`](https://github.com/r5n-labs/clis/commit/45132f9) fix(ariadne): stop the pre-push verify from re-running commands (#195)
  <details>
  <summary>Details</summary>

  * chore: add the ari contract for a command-free pre-push verify
  
  Plain `ari verify`, the pre-push hook, re-runs every check, invariant,
  regression and command gate of the tasks that the unpushed commits touch,
  so pushing a branch with two done tasks makes the hook take minutes and an
  SSH push fails while it waits. The contract drafts a task in which local
  mode starts no command, lists each skipped gate as attested with a pointer
  to `ari verify --base <ref>`, and keeps `--base`, `--all`, `--replay` and
  the run queue's integration unchanged, with the suites that pin them locked.
  
  * fix(ariadne): stop the pre-push verify from re-running commands
  
  Plain `ari verify` is the pre-push hook. It re-ran every contract check,
  invariant, regression gate and command gate of every task in the
  unpushed commits, one after another, and hashed the whole checkout
  before the first command and after each. Pushing a branch with two done
  tasks made the hook take about 487 seconds, twice, and over SSH the push
  then failed: git reads the remote's refs before it runs the hook, and
  the remote closed the idle connection. The re-run bought no authority.
  The hook is early feedback, `git push --no-verify` skips it, and CI's
  `ari verify --base <ref>` is the boundary that re-runs the commands.
  
  Local mode now starts no command. A planned gate that runs carries its
  stage and whether settling it starts a command. After lost done tasks
  lose their gates, local mode takes every gate that would start a
  command out of `gates` and lists it under the task's `attested`, once
  per gate kind and stage, with the reason "not re-run before the push;
  ari verify --base <ref> re-runs it". A skipped gate neither passes nor
  fails a task. Everything that verify decides without a command stays as
  it was, including a regression gate whose frozen contract has no
  regression check, which still fails without a command. The run order is
  computed only when more than one task starts a command, so local mode
  makes no base worktree, runs no `regression.setup` and takes no
  checkout hash. `--base`, `--all`, `--replay` and the integration of
  `ari run --all` re-run every command as before.
  
  On a clone of the two-task branch the hook now starts no command and
  makes 83 git calls with no `write-tree`, and it finishes in about two
  seconds. Before, it started 19 commands and made 324 git calls with 20
  `write-tree` calls. New tests pin the commands and git calls that each
  mode starts with a recording probe and a git wrapper on the PATH of the
  CLI, the command-free findings of local mode, and the documentation.
  
  Behaviour change: plain `ari verify` no longer re-runs any check,
  invariant, regression or command gate, so a branch whose checks fail
  at HEAD passes the pre-push hook. Run `ari verify --base <ref>` in CI,
  or put `ari verify --base <upstream>` in the pre-push hook to re-run
  the commands at push time. The JSON report gains no key and loses none.
  
  * fix(ariadne): name ari verify --base in the hint for plugin-only agents
  
  `ari hook amp` and `ari hook opencode` fail with a hint that tells a
  person to rely on the AGENTS.md block, the git hooks and "'ari verify'
  in CI". Plain `ari verify` is the pre-push hook and no longer re-runs a
  check, invariant, regression or command gate, and in a CI clone whose
  remote-tracking refs hold HEAD it selects almost nothing, so that advice
  leaves CI without the mode that re-runs the commands. Every document
  already says that CI runs `ari verify --base <ref>`.
  
  The hint now names 'ari verify --base <ref>' in CI. A new test spawns
  `ari hook` for both agents and fails on the old hint.
  
  * docs(ariadne): describe the command-free pre-push verify in one place
  
  The documents of the command-free pre-push `ari verify` had four
  problems.
  
  - The design described local mode in the range bullet, and the
    reference in What runs. Both documents repeated it elsewhere: the
    reference's `ari verify` row and the design's attested bullet.
  - The documents described the present relative to the past ("exactly as
    before", "the hook went from 19 commands ..."). After the release,
    "before" refers to nothing.
  - Two sentences of Recomputed gates still said, for every mode, that a
    regression or command gate runs again.
  - The advice to put `ari verify --base <upstream>` in the pre-push hook
    did not say which reference to use. The obvious one, `@{upstream}`,
    names no commit on the first push of a branch without an upstream, so
    such a hook would refuse every first push.
  
  SECURITY.md said that the git hooks decide, and that verify runs its
  commands in one checkout, without saying that the pre-push hook now
  re-runs none of them. The README's CI row did not list the contract's
  checks and invariants, although CI is now the only place that re-runs
  them.
  
  Both documents now describe local mode once, under What runs, and point
  to it from the range, the `ari verify` row and the attested list. The
  wording is in the present tense. The cost paragraph gives the git calls
  of the pre-push run without the before and after figures. The regression
  and command sentences now say "under `--base` and `--all`". The push-time
  advice names a fixed `<ref>`, such as `origin/main`, and says why
  `@{upstream}` fails. SECURITY.md says that only CI's
  `ari verify --base <ref>` re-runs the commands, and qualifies the
  one-checkout paragraph. The README's CI row lists the checks and
  invariants. The documentation test pins each text once, includes
  SECURITY.md, and rejects the old wording.
  </details>

</details>

### 🪨 Tests
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`e5b5c8a`](https://github.com/r5n-labs/clis/commit/e5b5c8a) test(ariadne): stop the local host checks matching commit hashes (#193)
  <details>
  <summary>Details</summary>

  Four privacy tests asserted that a task record does not contain "db7", the first label of the local host db7.corp.internal. The record also holds random hex hashes, so any that contained "db7" failed the test, about one run in a hundred. The tests now match db7 as a whole word, which no hex hash can do and every leak of the host still does.
  </details>

</details>

## 2026-12-19 - @r5n/ariadne@0.11.0

**Packages**
- ✨ `@r5n/ariadne` 0.10.0 → 0.11.0

### 🪨 Features
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`be9eb6a`](https://github.com/r5n-labs/clis/commit/be9eb6a) feat(ariadne): make verify trust git history and sign people's decisions (#190)
  <details>
  <summary>Details</summary>

  ari verify takes its authority from git history rather than the task record: it proves each task's base, recomputes every gate git can prove (designs, criteria, regression and trusted command gates, people's approvals against the configuration in force) and lists what it takes on trust; it checks paths under .ari that are neither ari's state nor its configuration and, with requireTask, every commit outside a task. A person confirms each decision at a terminal by typing the task id, and decisions can be signed with SSH keys (ari install --signing, reported by ari doctor) that CI verifies. Raises the ariadne bundle budget to 800 KB.
  </details>

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (3)</summary>

- [`926d189`](https://github.com/r5n-labs/clis/commit/926d189) fix(ariadne): keep memory private, faithful and relevant (#191)
  <details>
  <summary>Details</summary>

  The guard on committed memory refuses near copies of local knowledge and secrets and personal data on every committed write, including contract checks with real-looking credentials; the sleep pass archives only exact duplicates, holds the knowledge budget, writes a ledger only when it changes something, prunes it, skips unattended runs and keeps journals, ledgers and snapshots private; the context pack surfaces rules scoped to the paths a task will create, keeps the task's own rules under a small budget, quotes stored text so it cannot forge sections, and splits long failures. A run's own block question is redacted, and the gates check every file an agent may write under .ari, including links. Raises the ariadne bundle budget to 700 KB.
  </details>
- [`7e3c72c`](https://github.com/r5n-labs/clis/commit/7e3c72c) fix(ariadne): resume stranded leases and keep unattended runs going (#189)
  <details>
  <summary>Details</summary>

  A skipped run lease resumes once its cause is fixed and blocks with a question after 2 skipped runs; a failing or dirty run.setup is undone, also in a worktree that waited for trust; one broken task worktree, held lock or integration error skips only that task, and --watch backs off instead of ending; ari removes only its own worktree registrations, never runs git worktree prune, and takes over its own dead lock after a host rename; run.notify keys events on outcome, stage, reason and action and retries failed sends from a persistent outbox. Answers to the run's own blocks stay task notes. Raises the ariadne bundle budget to 680 KB.
  </details>
- [`a2023a7`](https://github.com/r5n-labs/clis/commit/a2023a7) fix(ariadne): harden model names, review limits and the shell hook (#187)
  <details>
  <summary>Details</summary>

  Model names follow one rule (a letter or digit first, then letters, digits and . _ - : / @ + = [ ] #, at most 200 characters) in the configuration, every --model flag, the install and agentArgv, so a name can no longer become an agent flag. The review copy keeps every known launcher file at the task's base, and the review recheck hashes the tree before and after each review or approval gate and after the stage's last gate. Reviews get their own limit, review.timeoutSeconds, defaulting to the larger of 1800 seconds and checkTimeoutSeconds, outside the gates hash and the trust record. The before-shell hook resolves the names a command uses and asks only when a write can reach ari's protected state or a locked file, and denies instead of asking inside an unattended run. Raises the ariadne bundle budget to 640 KB and this repository's checkTimeoutSeconds to 1800.
  </details>

</details>

## 2026-12-11 - @r5n/ariadne@0.10.0

**Packages**
- ✨ `@r5n/ariadne` 0.9.1 → 0.10.0

### 🪨 Features
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (4)</summary>

- [`619a569`](https://github.com/r5n-labs/clis/commit/619a569) feat(ariadne): notify a person when an unattended run needs them (#182)
  <details>
  <summary>Details</summary>

  run.notify names a trusted command that receives one JSON event on stdin when an unattended run's task needs a person, is integrated, left over or unavailable, or when the run ends; repeated outcomes are not sent again, a failing notifier only warns, and its output goes to an append-only notify.log.
  </details>
- [`f270b34`](https://github.com/r5n-labs/clis/commit/f270b34) feat(ariadne): add an opencode agent preset for tasks (#181)
  <details>
  <summary>Details</summary>

  Adds an opencode preset (opencode run --standalone --agent build with --model) for the task role only: OpenCode's plan agent was observed writing through its shell tool, subagents and a permissive user configuration, so --role review, --role both and --review-agent opencode are refused. The installer derives its preset names from the presets, and the review copy withholds OpenCode's configuration.
  </details>
- [`efcf5a5`](https://github.com/r5n-labs/clis/commit/efcf5a5) feat(ariadne): keep the run queue watching for new work (#183)
  <details>
  <summary>Details</summary>

  ari run --all --watch runs each pass as a child 'ari run --all --json', starts a new one when a signature of the refs, leases and leased worktree state changes, retries refusals a person can clear and unavailable tasks after a floor, and stops the pass in progress on a signal. Raises the ariadne bundle budget to 600 KB.
  </details>
- [`9135c3d`](https://github.com/r5n-labs/clis/commit/9135c3d) feat(ariadne): order and group tasks with priority and labels (#180)
  <details>
  <summary>Details</summary>

  Contracts gain optional priority and labels; ari next, the run queue and the brief order ready tasks by effective priority, then depth, then id, and ari task --label filters the list. Adds the autonomous ari pack and a Claude review agent for design review.
  </details>

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`4ea9836`](https://github.com/r5n-labs/clis/commit/4ea9836) fix(ariadne): listen for interrupts before an agent starts (#185)
  <details>
  <summary>Details</summary>

  Register the interrupt cleanup before an agent is spawned, so a signal in that window still stops the agent; wait for a killed agent group to be reaped in the worker crash test; report the signal and stderr when the SIGTERM test for 'ari run' does not see exit 143.
  </details>

</details>

## 2026-12-10 - @r5n/atlas@0.8.1

**Packages**
- 🐛 `@r5n/atlas` 0.8.0 → 0.8.1

### 🪨 Bug fixes
**Packages:** `@r5n/atlas`

<details>
<summary>Commits (1)</summary>

- [`cd28741`](https://github.com/r5n-labs/clis/commit/cd28741) fix(atlas): forward a signal that arrives while the command starts (#177)
  <details>
  <summary>Details</summary>

  atlas run spawned the command first and registered its signal
  forwarding afterwards. A SIGTERM or SIGHUP that reached atlas in
  between took the default action: atlas died with 128 plus the signal
  and left the command running without a parent to forward to. The
  handlers are now registered before the spawn, and a signal that comes
  before the child exists is sent to it as soon as it does. Parallel
  test runs exposed the window.
  </details>

</details>

## 2026-12-10 - @r5n/ariadne@0.9.1

**Packages**
- 🐛 `@r5n/ariadne` 0.9.0 → 0.9.1

### 🪨 Bug fixes
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`52b8d79`](https://github.com/r5n-labs/clis/commit/52b8d79) fix(ariadne): stop asking for git hook lines that lefthook already runs (#174)
  <details>
  <summary>Details</summary>

  ari install warned on every run that lefthook, husky or core.hooksPath
  manage the git hooks and printed the lines to add, even when the
  manager already ran ari scope --staged and ari verify. ari now reads the
  manager's configuration and drops the warning and the interactive step
  once both commands are there; ari doctor says the manager runs ari's
  checks, and the install report counts the git hooks as installed.
  </details>

</details>

## 2026-12-10 - @r5n/ariadne@0.9.0, @r5n/sisyphus@0.16.1

**Packages**
- ✨ `@r5n/ariadne` 0.8.0 → 0.9.0
- 🐛 `@r5n/sisyphus` 0.16.0 → 0.16.1

### 🪨 feat(ariadne): import Claude Code auto memory with memory --import and keep private facts in local knowledge
**Packages:** `@r5n/ariadne`

<details>
<summary>Description</summary>

  ari memory --import lists the files of Claude Code's auto memory for this repository as candidates, with hashes, statuses, suggested kinds and tiers and privacy flags; ari memory --import --apply <file> checks a proposal whole and writes its entries, citing claude-memory:<sha256>, and ari memory --import --undo removes what one import created. ari note --local writes local knowledge under the git common directory, which every worktree of the clone shares and git never tracks; ari memory lists, searches, shows, archives and unarchives it with a marker, and ari doctor checks it. While Claude Code's auto memory is off and its project directory holds pending files, the session start adds an Import: part outside an unattended run, bare ari suggests ari memory --import, ari install names it first under next and ari doctor warns. Imported text is fenced in the context pack and ari memory <id> and quoted in a code span in the brief. Behaviour change: ari note, ari note --global and sleep proposals refuse a text that repeats an active local entry. Behaviour change: the design gate fails a design that cites a local entry or repeats its text, and the design template's Context instruction asks for committed entries only. Behaviour change: the fourth session-start memory line and the AGENTS.md block's privacy sentence now send private host names and personal data to ari note --local, so bare ari suggests ari install until an older block is refreshed.
</details>

### 🪨 feat(ariadne): settle run outcomes so waiting for a person or a missing verdict spends no attempt
**Packages:** `@r5n/ariadne`

<details>
<summary>Description</summary>

  Behaviour change: ari done reports the outcome waiting, with exit 1 and no attempt spent, where it reported failed for a missing or stale approval (or a review that falls back to one); the result is kept in lastFailure and ari next prints the new action wait, which session start shows as a Wait: line, the suggestions as 'ari approve <id>' and the stop hook allows. Behaviour change: a review agent that times out, exits non-zero, prints no valid answer, changes its copy or sees the tree change gives no verdict; ari done then reports unavailable and records nothing, and the review gate's summary says that the agent gave no verdict. Review agents may answer the new verdict escalate with a question, which blocks the task with 'The reviewer asks: <question>' without an attempt, and the review prompt now carries the people's answers to the task's earlier blocks. An unchanged tree keeps its verdict: after a fail verdict, ari done and ari check reuse the stored result instead of starting the reviewer again. Behaviour change: ari run settles an approved stage without a turn, ends waiting with no turn while a stage waits or the contract changed after it was frozen (instead of failing with an error), bounds every turn with the agent's timeoutSeconds or the new run.turnTimeoutSeconds, settles a timed-out turn only when that spends no attempt, retries silent turns and missing verdicts run.retries times after run.retryDelaySeconds, ends unavailable after that, and stops each task agent's process group after its turn, background processes included. Its report gains settles, and each turn gains startedAt, durationMs, ended and settled. Task agents see ARI_RUN; while it is set, ari approve, ari memory --restore, ari uninstall and ari run refuse with the tag InsideRun, a note records by run and never re-opens a waiting stage, and session start prints the unattended rules. The optional run configuration key (turnTimeoutSeconds, retries, retryDelaySeconds) is not written by ari install and is outside the frozen gates and the trust digest; an older ari rejects a configuration that holds it, and a task record with a note that an agent wrote during a run (by run), so upgrade every copy of ari that reads the repository, CI included, before the first ari run.
</details>

### 🪨 feat(ariadne): add the run queue: ari run --all takes every ready task through its own worktree and integration branch
**Packages:** `@r5n/ariadne`

<details>
<summary>Description</summary>

  ari run --all takes every ready task committed on the integration branch (run.branch, default ari/integration) through its own worktree under .ari-worktrees/<id> on the branch ari/task/<id>, commits it with the user's hooks, rebases it, verifies it again on the combined tree and moves the integration branch forward by compare-and-swap; it never pushes, fetches or changes the launch checkout. ari run --report prints the newest report, live while a run is going, and the text report leads with what each waiting task needs: cd into the task worktree, then approve. New optional run keys: run.branch, run.worktrees, run.copy (ignored files copied into each worktree) and run.setup (commands run in each new worktree, part of the trust digest only when non-empty). A task whose turn timed out or crashed ends unavailable and the queue goes on; after two runs in a row ari blocks it with a question that names the cause and its log, and the queue stops only when the agent cannot start or two tasks end unavailable in one run. A crashed run is recovered by the next one, which stops only the agent processes it can prove it started. Behaviour change: ari next no longer offers a task that a run's lease holds or that is done on the unmerged integration branch, and ari task <id> --start and ari run --task <id> refuse such a task with TaskHeldElsewhere or TaskDoneOnBranch. Behaviour change: ari approve <id>, --answer and --contract refuse with TaskHeldElsewhere outside the worktree that holds the task. Behaviour change: ari scope --staged accepts ari's own commit of a done task without an active task. Behaviour change: the automatic sleep pass no longer runs while ARI_RUN is set, so run ari memory --sleep after integrating. ari task --new and --ready now say to commit the task files so that a run sees them, and bare ari suggests ari run --report while the last run waits for a person.
</details>

### 🪨 feat(ariadne): add the memory browser and task notes with memory --browse and memory --notes
**Packages:** `@r5n/ariadne`

<details>
<summary>Description</summary>

  ari memory --browse opens an interactive browser in a terminal over the committed and local knowledge entries (rules first, filtered by kind, status, tier, task and paths), a search, every task with its notes and answers, and this worktree's snapshots; it archives and unarchives as the commands do, asks before it archives a constraint or decision, and never offers a snapshot restore. ari memory --notes lists every task with counts of its notes, answers and entries, and ari memory --notes <task> shows a task's notes with their indexes, its questions and answers, the entries it produced and used, and its snapshots. --kind, --task, --path and --tier filter ari memory and ari memory --search; --task also keeps its meaning with --snapshot and --snapshots. On a terminal, bare ari memory points to the browser with one stderr line. Behaviour change: the text output of every ari memory mode (the list, ari memory <id>, --search, --notes, --snapshot, --snapshots, --snapshots <id>, --restore, --sleep and --import) and of ari context writes control and format characters as \uXXXX escapes, and the list and search lines mark entries with an import source as (imported); JSON output is unchanged.
</details>

### 🪨 feat(ariadne): add the run ledger: every agent process of a run is recorded with its log, usage and totals
**Packages:** `@r5n/ariadne`

<details>
<summary>Description</summary>

  Every ari run records each task and review agent process in <git-common-dir>/ari/run/turns/<run>.jsonl (a launch line, an exit line with its exit code, duration, signal and timeout, and a settled line per settle) and writes each process's output to run/logs/<run>/<task>-<n>.log or <task>-<n>-review.log. The report of ari run --all carries turnCount, durationMs, tokens, costUsd, usageTurns, tail and interruptedLog per task, and its text form prints them. The new optional key run.usage names a parser (claude-json, claude-stream-json, codex-jsonl, gemini-json or gemini-stream-json) that reads tokens and cost from a task agent's own output; it needs no trust and no contract acceptance, and an older ari rejects a configuration that holds it. ari doctor adds the checks run lock, run leases, run worktrees, run agent groups, run branch and run setup once run state exists; they only warn. Behaviour change: every ari run writes a turns file and logs under run/, kept for the newest 20 runs. Behaviour change: agents see pipes instead of the terminal; ari forwards their output as before and, in JSON mode, to stderr. Behaviour change: reading an agent's output stops 5 seconds after its process group ended, also for a person's ari review. Behaviour change: inside a run, ari done, ari check and ari review append their review agents to the run's turns file. The report files of ari run --all have mode 0600 in a directory of mode 0700.
</details>

### 🪨 feat(ariadne): run independent tasks at once with parallel run workers (ari run --all --workers)
**Packages:** `@r5n/ariadne`

<details>
<summary>Description</summary>

  ari run --all --workers <n> and the new optional key run.workers (a whole number from 1 to 8, default 1) run up to n tasks at once, each in a child process of the same ari that runs ari run --task <id> --json in the task's worktree. Two tasks run at once only when the static prefixes of their scope and lock globs do not meet, and conflicting tasks start in queue order; the supervisor alone integrates, one task at a time, and a task that finishes after another was integrated is rebased onto it and checked again. Each child's stderr goes to <git-common-dir>/ari/run/workers/<run>/<id>.log and its report to <id>.json beside it, mode 0600 and pruned with the run ledger's files; the supervisor's stderr gets one line per task start and end. The report names workers and, per task, worker with the log, result and exit code. SIGINT, SIGTERM and SIGHUP stop every child within a 15-second grace before the run ends interrupted; a child that dies leaves its task skipped with a reason that names its log; a supervisor that dies leaves its children working, and the next run adopts them. run.workers needs no trust and no contract acceptance, and an older ari rejects a configuration that holds it. An ari run --all started while another live process owns a task's lease adopts that task (recovered kind adopted), starts no agent for it and integrates it once that process ends. The recovery of ari run --all writes itself as the owner of every lease whose owner is dead, so ari run in such a worktree exits 1 with RunInProgress while that run lives. ari run without --all in a task worktree whose lease names a dead run takes the lease over, stops an agent group left there that it can prove it started and resumes the task; there ari run --task with another task exits 1 with RunInTaskWorktree.
</details>

### 🪨 Features
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`637f5a9`](https://github.com/r5n-labs/clis/commit/637f5a9) feat(ariadne): run tasks unattended in a queue with workers, and browse and import memory (#167)
  <details>
  <summary>Details</summary>

  * feat(ariadne): settle run outcomes so waiting for a person or a missing verdict spends no attempt
  
  ari done counted a missing approval and a reviewer that timed out or
  answered nonsense as failed attempts, so an unattended run burnt its
  budget on stages that only a person, or a later retry, could pass.
  
  A classifier in domain/outcomes.ts now sorts a stage's failing gates.
  A stage that waits only for a person records a waiting result in
  lastFailure without an attempt; a review agent that gave no verdict
  records nothing; a valid escalate verdict blocks the task with the
  reviewer's question. ari next gains the wait action, which session
  start, the suggest hook and the stop hook follow. A stored fail
  verdict stands on an unchanged tree instead of rerolling the reviewer,
  and the review prompt carries people's earlier answers.
  
  ari run settles an approved stage before it starts an agent, ends
  waiting when the stage waits or the contract changed after it was
  frozen, bounds each turn with run.turnTimeoutSeconds, retries silent
  turns and missing verdicts run.retries times, and stops each task
  agent's process group gently so a nested ari done can clean up. Task
  agents see ARI_RUN; approve, memory --restore, uninstall and run refuse
  under it, notes written under it record by "run" and never re-open a
  waiting stage, and session start prints the unattended rules.
  
  * docs(ariadne): describe run outcomes, the escalate verdict and unattended runs
  
  The outcomes that ari done and ari run report changed, so the README,
  the reference and the design say when a stage fails, waits for a
  person, has no verdict or is escalated, that an unchanged tree keeps
  its review verdict, how the three run keys and ARI_RUN shape an
  unattended run, and why a long task raises run.turnTimeoutSeconds
  rather than the reviewer's timeoutSeconds. The reference holds the
  unattended prompt block byte for byte.
  
  * chore(ariadne): add the release stone for run outcomes
  
  A minor release carries the new waiting, unavailable and escalated
  outcomes, the run configuration key and ARI_RUN; the stone describes
  the behaviour changes in prose so the release notes name them.
  
  * build(ariadne): raise the size budget for the run outcomes
  
  The outcome classifier, the stored-review reuse, the unattended prompt
  and the turn and retry handling add about 3 KB to the bundle, which
  now measures 435.16 KB; the budget becomes that size plus 10 KB.
  
  * fix(ariadne): stop an interrupted run's task agent with the five-second stop
  
  The gentle stop (SIGTERM, up to ten seconds for the group to empty, then
  SIGKILL) is meant for the turn limit and the reap after the leader exits,
  so that a nested 'ari done' can clean up. An interrupt had picked it up
  as well, which made 'ari run' wait twice as long as the design says before
  it kills the agent's group.
  
  * fix(ariadne): let a task agent stop inside an unattended run
  
  Inside 'ari run' the session-start rules tell the agent to stop when the
  stage's work is complete because the run settles the stage itself, but
  the stop hook still blocked the first stop and told the agent to run
  'ari done'. The two instructions contradicted each other; the stop hook
  now allows every stop while ARI_RUN is set.
  
  * test(ariadne): pin the run's stop hook, retry line, answer limits and ARI_RUN rules
  
  The run outcomes tests counted prompts without reading the retry line,
  checked one short answer pair, never ran a reviewer inside a run and
  tried an empty ARI_RUN with one command only. They now check the retry
  line after a timed-out and a silent turn, the ten-pair, 1,000-byte and
  20,000-byte limits of the people's answers, that a reviewer started by
  the agent's own 'ari done' never sees ARI_RUN with any environment
  setting, that an empty ARI_RUN refuses none of the people-only commands,
  and that the stop hook allows a stop inside a run.
  
  * docs(ariadne): warn that run notes need an upgraded ari and say when a verdict is redone
  
  A note written inside 'ari run' records "by": "run", which an older ari
  rejects when it reads the task record, for example a pinned 'ari verify'
  in CI; the docs and the release stone warned only about the run key. The
  README also said a stored verdict is dropped only when a file in the
  scope changes, while any change to the tree outside the task records
  starts the reviewer again. The README now holds the unattended block,
  and the docs say that the stop hook allows every stop inside a run.
  
  * feat(ariadne): read the run queue's branch, location, copy and setup keys
  
  The run queue needs to know which branch it integrates on, where task
  worktrees live, which ignored files to carry into them and what to run
  in each before its first turn. The four keys are optional and have their
  defaults in code, so existing configurations keep working.
  
  run.branch is checked without git, so a name that git or ari's own task
  branches would refuse fails when the configuration is read. Only a
  non-empty run.setup joins the trust subject, because it starts
  processes; every existing trust record stays valid until someone adds a
  setup command, and ari approve --config lists each one.
  
  * feat(ariadne): run every ready task through its own worktree with ari run --all
  
  One ari run drives one task in the current checkout, so a backlog of
  ready tasks still needs a person to start each run and to keep parallel
  work apart. ari run --all reads the tasks committed on the integration
  branch, gives each its own worktree and task branch, drives it with the
  existing loop, commits it with the user's hooks, rebases it onto the
  branch, verifies it again on the combined tree and moves the branch only
  by compare-and-swap. ari run --report prints the newest report, also
  while a run is going.
  
  State that must outlive a crash is a file with a pid and a start token:
  the run lock and one lease per task. The next run stops only an agent
  group whose leader still carries the recorded token, aborts only its own
  rebase, and lists everything else for a person. Task worktrees are never
  removed with --force.
  
  A turn that timed out or crashed leaves only its task unavailable; the
  queue goes on and blocks the task after two such runs in a row, and
  stops only when the agent cannot start or two tasks fail in one run.
  Queue settles skip the sleep pass, and so does an agent's own ari done
  while ARI_RUN is set, because consolidation belongs after integration.
  
  taskChanges now narrows a reachable base to the nearest other task's
  finish, so a task rebased over another task's commit counts only its own
  files and ari verify --base passes on the integration branch. The bundle
  grows by about 51 KB, so the size budget rises to 497 KB.
  
  * feat(ariadne): guard tasks that a run holds or has finished on its branch
  
  A task that a run leaves in integration has no active pointer, and a
  task done on the unmerged integration branch is still ready in the
  launch checkout, so ari next would offer both again and two copies of
  the same work could start. Leases now count as claims, ari next hides
  tasks done on run.branch, and ari task --start and ari run --task refuse
  them with TaskHeldElsewhere or TaskDoneOnBranch.
  
  The record that a person approves lives in the worktree where the task
  runs, so ari approve <id>, --answer and --contract outside that worktree
  now refuse with TaskHeldElsewhere and name it, instead of changing a
  copy that the run never reads.
  
  ari's own commit of a done task has no active task, so ari scope
  --staged now accepts a commit that stages exactly one record turning
  done with every other file in that task's scope; any other commit keeps
  the requireTask rule. Bare ari suggests ari run --report while the last
  run waits for a person, and ari task --new and --ready say to commit the
  task files, because a run only sees tasks committed on its branch.
  
  * docs(ariadne): document unattended runs and what a person does in them
  
  The run queue adds commands, keys, state files, tags and a report, and
  it leaves people a few jobs beyond the four approvals: resolving a
  rebase conflict, a failed re-verification, a branch that moved outside
  ari, leftover agent processes and merging the integration branch. The
  README's new section leads with "cd into the task worktree, then
  approve", sets run.setup first and names the agent trust that ari never
  grants; the reference lists every tag, key, file and report key with a
  command for each person action.
  
  SECURITY.md says which ignored files ari run --all copies into task
  worktrees and how long they stay there, and the root .gitignore ignores
  the default worktree location for tools that do not read info/exclude.
  
  * chore(ariadne): add the minor stone for the run queue
  
  The run queue adds ari run --all and ari run --report and changes what
  ari next, ari approve and ari scope --staged accept, so ariadne takes a
  minor release; the stone describes each behaviour change in prose.
  
  * fix(ariadne): lead the run report with "cd into the task worktree, then approve"
  
  People reading a report of tasks that wait for them need the one rule
  that ari approve enforces first: the approval only works in the task's
  own worktree. The lead line now says so in the words the README uses,
  before the per-task commands.
  
  * fix(ariadne): close the spawn-hook and lock take-over races of the run queue
  
  The queue's spawn hook writes the lease under a lock that can time out.
  It ran before the interrupt cleanup was registered and without a guard,
  so a failure left the agent's group running unsupervised with its log
  open. The hook now runs after the cleanup is registered, and a failure
  kills the group, releases the cleanup and closes the log.
  
  Taking over the run lock replaced the lock file atomically even when it
  had disappeared meanwhile, so a third run that published its own lock
  exclusively in that window was overwritten and two runs went on. The
  take-over now replaces only a dead owner's lock and otherwise publishes
  exclusively again.
  
  * refactor(ariadne): define the TaskHeldElsewhere tag once
  
  worktrees.ts repeated the tag as a string literal although workflow.ts
  exported it. The constant now lives in worktrees.ts, which workflow.ts
  already imports, so both refusals share one definition.
  
  * fix(ariadne): keep ari run --all going and reporting through task failures
  
  Review found several ways a run left a stale report, a held lock, or a
  task that could never move again:
  
  - A run.setup program missing from PATH made Bun.spawn throw, and every
    error that was not an Exit escaped runQueue before the report was
    finished and the lock released. runLimited now reports a program that
    cannot start, so only that task is skipped. Any other error becomes a
    RunFailed exit, and the run always writes its failed report and
    releases the lock.
  - Git calls inside task worktrees during integration and recovery now go
    through taskGit. A RunGitFailed there leaves the task in integration at
    its current step instead of ending the run. A task worktree whose
    record cannot be read is now skipped and kept, instead of failing
    every run at recovery.
  - A failed re-verification was retried only when the task branch moved.
    It now also runs again when the integration branch's tip differs from
    the lease's tip. The lease's fork is now recorded as soon as ari
    rebases or finds the tip already in the branch, so the next rebase
    replays only the task's own commits.
  - The queue claimed a lease without checking its owner, so it could take
    a task back from a person's ari run that had taken it mid-run. The
    claim now happens under the lease lock, and the pick step keeps leases
    that another live process drives.
  - The block after two unavailable runs in a row returned before the
    check that stops the queue at the second unavailable task, so an
    outage blocked every task in turn. The stop now comes first.
  - Integration failures put git commands into action, which the report
    reserves for the four ari approve commands. Their action is now null,
    and the reason names the command and the worktree.
  
  * fix(ariadne): end the run report with the merge line and document null actions
  
  The text report ended with a summary line after a merge sentence that
  differed from the specification. The summary now comes first, and the
  report ends with "Merge <branch> into your branch when you want its
  work; ari never pushes." while the branch is ahead.
  
  The reference and README now say that integration and leftover rows
  have no action and that their reason names the command. The reference
  also says that every run past the refusals writes its report, including
  RunFailed.
  
  New tests pin the commit hint of 'ari task <id> --ready', the text of
  the notOnBranch row, and the last line of the text report.
  
  * feat(ariadne): record every agent process of a run in a turns file with its own log
  
  A run's report said a task was unavailable but not why, and nothing
  recorded how long agents ran or what they cost. Every ari run now
  appends a launch, an exit and a settled line per process and settle to
  run/turns/<run>.jsonl under run/locks/turns.lock, ending a half-written
  line first so a crashed writer damages only its own record, and writes
  each process's output to run/logs/<run>/<task>-<n>.log or
  <task>-<n>-review.log with mode 0600.
  
  Agents now get pipes: ari forwards their output as before, keeps stdout
  free for the document in JSON mode, and stops reading five seconds
  after the group ended so a process that left the group cannot hang a
  turn. The optional run.usage key names a parser for a task agent's own
  output; it sits outside trust and the frozen gates and never changes an
  outcome. The queue's report gains per-task totals, the log tail of an
  unavailable task and the log of a process that a killed run left open,
  and report files become mode 0600 because the tail holds agent output.
  Inside a run, ari done, ari check and ari review add their review
  agents only when ARI_RUN names a run with an open turn of that task.
  
  The bundle grows past its budget, so the cap moves to 522 KB.
  
  * feat(ariadne): warn in ari doctor about what runs left behind
  
  A killed run can leave a stale lock, broken leases, stray worktrees or
  agent groups, and a run without run.setup starts worktrees without the
  checkout's dependencies. Once run state exists and the configuration is
  readable, ari doctor adds six read-only checks for these that warn with
  a hint and never fail, so doctor keeps changing nothing.
  
  * docs(ariadne): document the run ledger, its logs, usage parsers and doctor checks
  
  People need to know where a run's records and logs live, that logs hold
  whatever agents printed, and how to get token figures without touching
  the reviewer's entry, whose output must stay a verdict and whose whole
  entry the frozen gates cover. The security policy now says the logs and
  the report's tail stay in the clone with mode 0600.
  
  * chore(ariadne): add the minor stone for the run ledger
  
  The run ledger changes what ari run writes and how agents see their output, so ariadne needs a minor release that says so.
  
  * refactor(ariadne): keep the usage parser names in the domain layer
  
  The configuration and its types imported the parser list from
  services/run-ledger/usage.ts, the only place where src/domain depended
  on src/services. The names and statuses now live in
  domain/usage-parsers.ts, which the configuration, the turns schema and
  the parsers all read.
  
  isUsageParser was exported but never used, because configuration
  validation goes through readEnum; it is removed.
  
  * fix(ariadne): let nested commands ignore a turns file they cannot read
  
  Inside a run, ari done, ari check and ari review look for the open task
  turn that ARI_RUN names, and the design says they record nothing and
  fail on nothing when there is none. ledgerFromEnvironment only caught
  Exit, so an error such as EACCES on the turns file made ari done fail
  before any gate ran. Reading the run paths and the turns file now
  yields no ledger on any error; resolving the active task keeps its
  behaviour.
  
  * fix(ariadne): open each agent's log before the agent starts
  
  The log was opened by the output pump after the agent had been spawned
  in its own process group and outside any error handling. When the open
  failed (EEXIST, EACCES, ENOSPC, EMFILE), the agent kept running with
  nothing to reap it, its launch line stayed open and a bare fs error
  escaped without the agent's name.
  
  The ledger now opens the log right after it appends the launch line.
  A failure records an exit with the error and throws an AgentStartFailed
  exit that names the agent, the log path and the task, so no process is
  started and the queue treats it like any other agent that cannot start.
  The package guide describes both this and the narrower null contract of
  ledgerFromEnvironment, and where the usage parser names now live.
  
  * fix(ariadne): create the run reports directory with mode 0700
  
  SECURITY.md says the logs and the reports are kept in directories of
  mode 0700, because a report's tail repeats what an agent printed.
  writeReport created run/reports/ with the default mode; it now uses the
  same private directory helper as the turns and logs directories, and
  the run-logs test asserts the directory mode.
  
  * test(ariadne): pin review usage and run setup with an ignored node_modules
  
  The review usage test let the reviewer print only a verdict, which the
  claude-json parser never recognises, so it passed even if review agents
  were given a parser. The reviewer now prints a Claude Code result that
  the configured parser would read, and the test asserts the review exit
  still carries null usage.
  
  The doctor run setup criterion names an ignored node_modules that must
  turn ok once run.setup holds a command; only the unignored .venv case
  checked that. Both fixtures now run through the same test.
  
  * test(ariadne): give the JSON documents test back its mcp-parity path
  
  The command surface renamed tests/cli/mcp-parity.test.ts to
  json-documents.test.ts when it rewrote the file for the merged
  commands. The file is a criterion test of ariadne-scope-reduction, and
  the done-task checks of the command surface, run outcomes, run queue
  and run ledger all run it by that path, so each of them failed on a
  file that no longer existed. The command surface's design also says
  that such a file is rewritten in place and never renamed.
  
  The content stays as the command surface left it; only the path goes
  back.
  
  * build(ariadne): put the bundle budget back on the 16 KB grid
  
  The run ledger grew the bundle from 488.2 KB to 511.8 KB. That is 23.5
  KB against the design's estimate of about 10 KB, and more than the 18
  KB that calls for a look before the budget moves. Comparing the
  metafiles of 98de1e82 and the ledger's tip accounts for all of the
  growth in the ledger's own modules and its plumbing; core, banditypes
  and every unrelated module kept their size, apart from 0.3 KB of
  renamed identifiers.
  
  The planned parts weigh 20.8 KB: the turns file, its closed schema and
  the ledger handle (5.9, against 2; the estimate left out the schema),
  the five usage parsers (5.2, against 3), the doctor's run checks (3.5,
  against 1.5), the report keys, totals and text (3.1, against 1), the
  pipes, logs and drain (1.9, against 2), retention (0.8, against 0.5)
  and the run.usage key (0.4, against 0.5). The estimate left out the
  plumbing, 2.5 KB: the recorder in agent-process, the settled lines and
  the fault in the run loop, review recording and the queue's wiring.
  
  The ledger moved the budget to 522 KB, which is neither the measured
  size rounded up to the next multiple of 16 KB nor within the 512 KB
  that the owner has to approve exceeding. The rounded size is 512.
  
  * feat(ariadne): add run.workers and the static-prefix overlap rule
  
  Parallel run workers need a worker count that a clone can set once and a
  rule that decides which tasks may run side by side. run.workers takes a
  whole number from 1 to 8 (default 1) and sits outside the trust subject
  and the frozen gates, so adding it changes no started task.
  
  The overlap rule compares the static prefix of every scope and lock glob,
  the path before its first wildcard segment. It errs towards running tasks
  one after another, because a task may create files that no glob of the
  other matches yet, and it never lets two lock globs conflict on their own.
  
  * build(ariadne): raise the bundle budget to 534 KB
  
  The parallel run workers (the worker pool, adoption, the lease handshake
  and the worker process files) bring the bundle from 511.82 KB to
  523.12 KB, which the 512 KB budget no longer holds. The new budget is the
  measured size plus 10 KB.
  
  * feat(ariadne): run independent tasks at once with parallel run workers
  
  ari run --all --workers <n>, or run.workers, now runs up to n tasks at
  once. Each task runs in a child process of the same ari, which runs
  ari run --task <id> --json in the task's worktree, so a task runs the same
  loop alone or beside others and a crash loses at most that process. The
  supervisor keeps the lock, the integration and the report, fills free
  slots in the queue's pick order and starts a task only when it does not
  conflict with a running one. Each child's stdout and stderr go to private
  files under ari/run/workers/<run>/, pruned with the run ledger, so the
  supervisor's stdout keeps only the report. Signals reach every child with
  a 15-second grace before SIGKILL.
  
  A lease now names the one process that owns its task, and every change
  of owner happens in one hold of the lease lock. Recovery writes the
  current run into every lease whose owner is dead, and a lease whose owner
  still lives is adopted: the run starts no agent for it and settles the
  task once that process ends. This replaces leaving such a worktree under
  kept, which stranded the task when a supervisor died with its children
  still working.
  
  Behaviour change: ari run --all adopts a task whose lease another live
  process owns (recovered kind adopted) instead of listing it under kept,
  and ari run without --all in a task worktree whose lease names a dead run
  takes the lease over and stops an agent group that it can prove, where it
  refused before; there ari run --task with another task exits 1 with
  RunInTaskWorktree. The report gains workers and, per task, worker.
  
  * docs(ariadne): document parallel run workers
  
  Readers need to know how many tasks run at once, why two tasks wait for
  each other, where each worker's output goes and what happens when a
  worker or the supervisor dies. The README gains a Parallel workers
  section, the reference documents the option rules, the overlap rule with
  its static prefix, the lease check of ari run, adoption, the crash rows
  and the report keys, and the design notes and the security policy name
  the worker files under ari/run/workers/. The run docs test now expects
  the report's workers key as well.
  
  * test(ariadne): cover parallel run workers at the CLI boundary
  
  Each criterion of the run workers design gets a test file that spawns
  ari run --all with stand-in agents. The agents find their task from the
  worktree name, write start and end markers outside the repository and
  wait for each other with bounded loops, so parallelism is proven by the
  markers rather than by timing, and a serial run fails instead of hanging.
  The files cover parallel starts, the overlap rule, integration order,
  the worker files and stderr lines, signals, crashes and adoption, the
  lease check of ari run, tasks that wait for a person or are unavailable,
  and the option, the config key and the docs.
  
  * chore(ariadne): add the minor stone for parallel run workers
  
  The next release of @r5n/ariadne needs a changelog entry for ari run
  --all --workers and run.workers, and the behaviour changes of the lease
  check and adoption need to reach readers before they upgrade.
  
  * feat(ariadne): import Claude Code auto memory and keep private facts in local knowledge
  
  ari switches Claude Code's auto memory off where it is installed, but
  the facts Claude Code already remembered stayed stranded in its memory
  directory, and the only advice was to retype them with ari note, which
  committed everything, private host names included.
  
  ari memory --import finds the project's memory directory as Claude Code
  does, lists its files as candidates with hashes, statuses, suggested
  kinds and tiers and privacy flags, and never writes Claude Code's files.
  --apply checks a proposal whole, writes entries citing
  claude-memory:<sha256> and records the decisions in a clone-wide ledger
  written before the entries; --undo removes what one import created.
  
  ari note --local and the import's local entries form a tier under the
  git common directory that git never tracks. Every reader marks it, the
  sleep pass never sees it, and notes, sleep proposals, imports and
  designs refuse to copy it into committed files. Imported text is fenced
  or quoted wherever an agent reads it.
  
  The session start, bare ari, ari install and ari doctor offer the
  import while auto memory is off and the project's own directory holds
  pending files. The bundle grows by about 34 KB, so the size budget
  moves to 468 KB.
  
  * docs(ariadne): document the memory import and the local knowledge tier
  
  The README, the command reference and the design describe the import's
  formats, status rules, privacy and type tables and lookup order, and
  the local tier with its marker and refusals. The migration step for
  Claude Code's MEMORY.md now names ari memory --import instead of
  retyping facts with ari note. The README warns that the local tier
  travels with copies of the project folder, and SECURITY.md says that
  the context pack and the session brief carry it to the agent's provider.
  
  * chore(ariadne): add the release stone for the memory import
  
  The memory import and the local knowledge tier ship in the next minor
  release of @r5n/ariadne.
  
  * test(ariadne): pin the design template's committed-entries instruction
  
  The template's Context instruction now asks for committed knowledge
  entries only, so the design command test checks the new phrase.
  
  * fix(ariadne): report a missing import proposal with the proposal hint
  
  The proposal path check resolved the file with realpathSync before the
  reader looked for it, so a wrong path made 'ari memory --import --apply'
  (and its --dry-run) fail with a raw ENOENT error and no hint. The path
  check now leaves a missing file to the reader, which reports "The proposal
  file <path> does not exist" with the usual proposal hint.
  
  * fix(ariadne): keep local ids out of the failed attempt in a task record
  
  The design gate names the local entry a design cites or repeats. A failed
  'ari done' stored those gate details as lastFailure in the committed task
  record, so a local id (12 hex digits of the private text's hash) could
  reach git and let anyone holding the repository confirm a guessed private
  fact. The recorded attempt now shows <local id> in place of each local id;
  'ari check' and 'ari done' still print the id for the person at the
  terminal.
  
  * fix(ariadne): serialise local tier changes and give a changed local entry its remedy
  
  The local lock that 'ari note --local' and the import apply hold did not
  cover every change to the local tier. The import undo hashed and removed
  files under the import lock alone, --archive and --unarchive of a local
  entry took no lock, and the apply checked the local budget and local twins
  before taking the local lock. A concurrent change could slip between the
  check and the write: an undo could delete an entry archived after it was
  checked, or a note could push the tier over knowledge.maxBytes.
  
  The undo now plans and removes under the import, sleep, knowledge-id and
  local locks, in the order the apply uses; the apply checks inside the
  local lock; and --archive/--unarchive of a local id read and rewrite the
  entry under the local lock.
  
  An undo refused because a local entry changed pointed at git and the
  sleep pass, neither of which applies to local entries. The problem line
  now names the local id, and the hint says that 'ari memory <id>
  --unarchive' restores an archived local entry.
  
  * test(ariadne): build the import suggestion cap fixtures from valid files
  
  The cap tests wrote ledger and knowledge files that ari cannot parse, so
  the suggestion vanished on the parse error and the assertions held even
  with the caps removed. The fixtures are now well-formed undo entries and
  local knowledge entries in the committed format: 100 ledger files keep
  the suggestion and 101 drop it, and exactly 2 MiB of ledger and knowledge
  bytes keep it while one more entry drops it.
  
  * refactor(ariadne): share the import command and the local tier hints
  
  'ari memory --import' was spelled out in three places and the local
  budget and fix hints in two, so a wording change could miss one. They are
  now single exports. The unused isPersonalType now carries the proposal's
  personal-file check it was written for, and nextImportId is private to
  the ledger.
  
  * refactor(ariadne): share the trust prompt's escape of hidden characters
  
  The memory views are about to print stored knowledge, notes and answers,
  which anyone who can push writes. They need the same escape of control
  and format characters that the trust prompt uses, so it moves into a
  domain module that both can call. The trust prompt's text is unchanged.
  
  * feat(ariadne): add the memory browser, task notes and memory filters
  
  A person who finishes a task or a project, or starts a new session, had
  only one-shot reads of what ari remembers: no way to narrow the entry
  list, no readable form of a task's answers or of the entries it produced
  and used, and nothing that joined them.
  
  ari memory --browse opens a loop of core's prompts over the knowledge
  entries (rules first, filtered by kind, status, tier, task and paths), a
  search, every task with its notes and answers, and this worktree's
  snapshots. Each view shows the text of a form without prompts, so the
  browser and the commands cannot drift: ari memory --notes [<task>] joins
  what ari keeps about a task, and --kind, --task, --path and --tier filter
  the list and --search for agents too. --task already named the task of
  the snapshot modes, so it names the task an entry came from as well.
  
  The browser writes only through archive and unarchive, asks before it
  archives a constraint or decision, and never offers a snapshot restore.
  It needs a terminal and refuses --json and other options; bare
  ari memory on a terminal points to it on stderr.
  
  Stored text is untrusted, so the text output of ari memory, ari context
  and the browser now escapes control and format characters, and entries
  with an import source carry (imported) in every one-line summary. JSON
  documents are unchanged.
  
  * docs(ariadne): document the memory browser, task notes and memory filters
  
  The README gains a Browsing memory part with what the browser shows, that
  it needs a terminal and that snapshots belong to one worktree. The
  reference documents --browse, --notes with its two documents, the four
  filters and the escaping of stored text, and the design explains why the
  browser is a mode flag whose views are the commands' own text.
  
  * chore(ariadne): add the release stone for the memory browser
  
  The browser, the task notes and the filters ship as a minor release of
  @r5n/ariadne. The bundle grows by about 6 KB over its 468 KB budget, so
  the budget rises to the measured 474 KB plus a 10 KB margin.
  
  * docs(ariadne): point the package guide at the memory browser
  
  Agents that change ari's memory commands need to know that the browser's
  views are the commands' own text and that every stored text goes through
  the shared escape, so the guide says where both live.
  
  * fix(ariadne): escape stored text in the sleep, import and snapshot save output
  
  The docs promise that the text output of every ari memory mode writes
  control and format characters as \uXXXX, but --sleep printed note
  first lines and entry diffs raw, --import printed Claude Code memory
  bodies raw, and --snapshot printed its warnings raw. A stored ESC
  sequence could therefore repaint the terminal through those modes.
  
  Pass their renderers through escapeHidden, and pin the escape of the
  entry list, --search, --snapshots and --snapshots <id> with tests
  that fail when a renderer drops it; the browser comparison passed
  either way because both sides came from the same renderer.
  
  * fix(ariadne): print the task notes snapshot line as designed
  
  The design fixes the last line of 'ari memory --notes <task>' as
  "Snapshots in this worktree: <count>; ari memory --snapshots --task
  <id> lists them", but a task without snapshots dropped the pointer to
  the command. Print the designed line for every count.
  
  Document the text forms of --notes in the reference, including the
  one refinement kept on purpose: counts of one use the singular noun.
  The one-task block in the reference was JSON under a text fence.
  
  * refactor(ariadne): share one count helper and drop unused exports
  
  The memory browser added two identical count helpers next to the one
  in snapshot-render.ts; keep a single one in domain/plural.ts. Remove
  isFiltered, which nothing calls, and stop exporting TIERS,
  LABEL_MARGIN, latestActivity, answersOf and entrySummary, which only
  their own modules use.
  
  * chore(ariadne): name the sleep, import and snapshot save output in the release stone
  
  These modes now escape stored control characters too, so the stone's behaviour change has to list them for the changelog to be accurate.
  
  * fix(ariadne): mark local entries in the archive and unarchive output
  
  Every text output that shows a local entry is meant to carry the
  "(local: never copy into a committed file)" marker, but ari memory <id>
  --archive and --unarchive printed "Archived fact local:..." and
  "Restored fact local:..." without it, and the browser's confirmation
  lines did the same.
  
  Both now share renderArchived and renderUnarchived, which append the
  marker for a local id only. The tests pin the text of both commands for
  a local and a committed entry, and that the browser logs the same line
  as the command.
  
  * fix(ariadne): name --import in the usage errors of --apply, --undo and --dry-run
  
  --import also takes --apply, --undo and --dry-run, but a misplaced one
  still said "--undo applies only with --sleep" or "--dry-run applies only
  with --restore or --sleep", and the hint offered only the sleep and
  restore forms. An agent that typed 'ari memory --undo' was sent to the
  sleep undo instead of the import undo.
  
  --if-due keeps its sleep-only message. --apply and --undo now name
  --sleep or --import and show both forms; --dry-run names every mode
  that takes it and shows the import form as well, as the option
  descriptions and the reference already do.
  
  * test(ariadne): pin the escapes of the snapshot save and restore text
  
  The escapes that 8bda03aa added to the --snapshot warnings and that the
  browser commit added around the --restore output, context pack
  included, had no test, so dropping either escapeHidden call passed the
  suite.
  
  The save test captures a design path holding ESC that is a directory,
  so its warning carries the character; the restore test stores a
  constraint holding ESC, BEL and U+202E in the snapshot's context pack.
  Both assert the \uXXXX escapes and no raw character in the text, and the
  raw text in JSON. Both fail with the escapes removed.
  
  * fix(ariadne): use the singular noun in the browser's task hints
  
  The hint of each task in the browser's Tasks select always used the
  plural, so a task with one entry showed "1 entries", while ari memory
  --notes prints the singular noun for a count of one. The hint now uses
  the shared count helper, and the test pins the hints of two tasks,
  one of them with a single entry.
  
  * refactor(ariadne): use the count helper in the import output and drop removeLocalEntry
  
  The import's apply and undo summaries and the local knowledge doctor
  check still built "entry" and "entries" by hand after d50c2cfd added
  the shared count helper; they use it now, with the same output.
  
  removeLocalEntry had no caller, because the import undo removes local
  files itself, so it goes with its rmSync import.
  
  * chore(ariadne): name --restore among the escaping modes in the release stone
  
  The browser commit also wrapped the --restore text, restored context
  pack included, in the escape of control and format characters, but the
  stone's list of modes whose text output changes left it out.
  
  * refactor(ariadne): stop exporting browser helpers used only in their module
  
  label, entryLabel and entryHint in browse-format.ts and the Navigation
  type in browse-session.ts have no importer outside their own file, like
  the helpers whose exports d50c2cfd already dropped. Keeping them module
  private keeps the browser's public surface to what other modules use.
  
  * docs(ariadne): name the lines that carry the imported mark
  
  The README said imported entries carry (imported) in every line that
  shows them, but the archive and unarchive confirmations, the
  "Entries it used:" line of --notes and the snapshot view print bare ids.
  Name the places that do mark them: the list, --search and --notes entry
  lines, the ari memory <id> header, the browser's entry labels and the
  entry lines of ari context.
  
  * test(ariadne): pin that an unattended run's session start has no import hint
  
  The run lane and the memory lane both extended the session start. An
  unattended run has no person to review an import proposal, and its rules
  keep the agent on the active task, so the Import part is left out whenever
  ARI_RUN is set. The test fails if the hint reaches a run's agent.
  
  * test(ariadne): pin that a waiting stage's record hides local ids too
  
  The memory lane keeps local ids out of the failed attempt stored in a
  committed task record, and the run lane added a second writer of that
  field for stages that wait for a person. Both writers now hide local ids,
  and the test covers each of them.
  
  * fix(ariadne): start no worker child once a run is interrupted
  
  The interrupt cleanup stops the children that run when the signal
  arrives, but the main flow went on preparing the next task while the
  cleanup waited for them. When that preparation ended within the grace
  period, the supervisor spawned a child that nobody signalled: it passed
  the handshake, started its agent and outlived the supervisor. The pool
  now checks the interrupt in the same synchronous step as the spawn, as
  the agent start already does, so no child starts after the signal.
  
  * fix(ariadne): read a worker's result without a closed key list
  
  The supervisor read a child's run report and error document against a
  fixed list of keys. A child that runs a newer ari during a long run, for
  example after an upgrade, could add one field and turn every finished
  task into a crash: reported skipped and recovered instead of integrated.
  The supervisor now checks only the fields it uses (outcome, reason and
  waitsFor, or the error's tag, message and hint) and ignores the rest.
  
  * docs(ariadne): correct how parallel workers handle errors and one worker
  
  The reference said that a child's ConfigNotTrusted error stops the queue,
  while the supervisor makes that task wait for 'ari approve --config' and
  goes on, and it left out the skipped fallback for other errors. It also
  said that one worker drives each task in its own process, when the queue
  then drives every task inside the 'ari run --all' process and starts no
  child. The README, published to npm, named this repository's old tasks
  as its overlap example; it now uses a general one.
  
  * fix(ariadne): give an out-of-range --workers the designed hint
  
  The design fixes the hint for a --workers value outside 1 to 8 as "Pass
  --workers <1-8>, or leave it out to use run.workers (default 1)", and
  the code printed other wording. The command, the reference and the test
  now use the designed text, and the test pins the message and the hint
  exactly instead of a fragment of the range.
  
  * chore(ariadne): describe the final run and memory behaviour in the stones
  
  The run queue, the run ledger and parallel workers ship in one release,
  so the workers stone's "instead of listing its worktree under kept" and
  "where it refused before", and the ledger stone's report fields that the
  report "gains", described states that no release had. Those sentences now
  state the final behaviour. The memory import stone also says that the
  session start leaves the Import part out inside an unattended run, as the
  merged lanes do.
  
  * build(ariadne): raise the bundle budget to 585 KB
  
  The run lane and the memory lane each raised the budget for their own
  code from the same base, so the combined bundle measures 574.24 KB
  against the run lane's 534 KB. The budget is the measured size rounded
  up plus 10 KB.
  
  * test(ariadne): share the process and newest-report helpers of the run tests
  
  The worker tests carried a copy of the alive helper that the other tests
  import from helpers/process, and the recovery and crash tests each read
  the newest report to find an adopted task, beside a copy of waitFor. They
  now import alive from helpers/process and waitFor and one
  adoptedInNewestReport helper from helpers/workers.
  
  * docs(ariadne): list the run report row in the order of the suggestions
  
  The reference lists bare ari's suggestion rows in the order the hook
  builds them, and the memory lane placed the import row last among them.
  The run queue's 'ari run --report' row, which follows the state row, was
  named only in the section on leases, so the ordered list now names it in
  its place.
  
  * fix(ariadne): say that only more than one worker starts worker processes
  
  With one worker every task runs inside the ari run --all process, so the option text no longer says that each task gets its own process.
  
  * test(ariadne): read a carried file's mode with GNU stat before BSD stat
  
  On Linux 'stat -f' reports the file system and exits 0, so the BSD form must come second for the mode check to hold on CI.
  </details>

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`8eb82bd`](https://github.com/r5n-labs/clis/commit/8eb82bd) fix(sisyphus): hash a release plan independently of its stone order (#169)
  <details>
  <summary>Details</summary>

  roll --pr hashed the plan with its stones in collection order, pending
  stones first and generated stones after them, while publish-only reads
  the archived stones back sorted by file name. A generated stone is
  numbered after the count of pending stones, so when the pending stones
  carried higher numbers the two sides hashed the same stones in a
  different order and publish-only refused a plan that had not changed.
  </details>

</details>

### 🪨 Other changes
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`dbe3048`](https://github.com/r5n-labs/clis/commit/dbe3048) Revert "chore(release): @r5n/ariadne@0.9.0 (#168)" (#170)
  <details>
  <summary>Details</summary>

  This reverts commit 2a7367ff32f1d8d77090c00694b30e4aa3a0cc3c.
  </details>

</details>

## 2026-12-10 - @r5n/argus@0.7.0, @r5n/ariadne@0.8.0, @r5n/atlas@0.8.0, @r5n/cli-core@0.8.0, @r5n/hydra@2.1.0, @r5n/sisyphus@0.16.0, @r5n/tools@0.6.0

**Packages**
- ✨ `@r5n/argus` 0.6.6 → 0.7.0
- ✨ `@r5n/ariadne` 0.7.0 → 0.8.0
- ✨ `@r5n/atlas` 0.7.7 → 0.8.0
- ✨ `@r5n/cli-core` 0.7.7 → 0.8.0
- ✨ `@r5n/hydra` 2.0.1 → 2.1.0
- ✨ `@r5n/sisyphus` 0.15.7 → 0.16.0
- ✨ `@r5n/tools` 0.5.6 → 0.6.0

### 🪨 feat(argus): send Clef models to a self-hosted System One endpoint
**Packages:** `@r5n/argus` · `@r5n/ariadne`

<details>
<summary>Description</summary>

  CLEF_API_URL with CLEF_API_KEY moves clef, and CLEF_FLASH_API_URL with CLEF_FLASH_API_KEY moves clef-flash, from Cloudflare Workers AI to a self-hosted service that speaks the System One protocol and answers with the TypeSafe-shaped body. The variables are read from the environment only, follow the TYPESAFE_API_URL rules, and give the answers their own cache identity, so existing Workers AI caches stay valid. Each model reads only its own pair, so one host never receives another host's key. Ariadne passes the URL variables to every argus step and the keys to argus run only, and its trust prompt names them.
</details>

### 🪨 feat(hydra): merge commands, tier the help and suggest next commands
**Packages:** `@r5n/hydra`

<details>
<summary>Description</summary>

  Hydra's command surface shrinks to thirteen commands in three tiers: help lists init, start, stop, status and logs first, the rest under More commands, and hides the internal supervise until hydra help --all. Bare hydra and hydra --help suggest up to three next commands, read from the files in the home without contacting GitHub or running another program. Behaviour change: hydra create is now hydra start --create [--count n], which also starts the runners; hydra reconcile is now hydra cleanup --registrations, where --dry-run --yes runs as a dry run and exits 0 instead of exiting 2; hydra service status is bare hydra service; hydra service print is hydra service install --dry-run; hydra profile list, hydra profile default and hydra profile remove are hydra profile, hydra profile <name> --default and hydra profile <name> --remove; hydra alerts set and hydra alerts test are hydra alerts <discord|command> and hydra alerts --test. Each removed form exits 2 with RetiredCommand and names its replacement. Behaviour change: hydra init without --profile names the new profile main instead of default, so hydra init <url> --force now writes or overwrites main and leaves a default profile unchanged; init refuses the profile names list, remove and default. Behaviour change: hydra logs --open and hydra alerts test --burst are gone, and a config.json with the provider gitlab or the os windows fails to load. Behaviour change: hydra stop records a runner that is still stopping as stopped and exits 1 with RunnerStillStopping, and hydra service uninstall exits 1 with ServiceCommandFailed when systemctl disable --now or daemon-reload fails. A runner id given twice is acted on once. supervise keeps its name and flags, so installed services keep working. The bundle size cap (MAX_CLI_SIZE_KB) rises from 200 KB to 212 KB.
</details>

### 🪨 feat(ariadne): remove the MCP server and the skills, and switch off Claude Code auto memory
**Packages:** `@r5n/ariadne`

<details>
<summary>Description</summary>

  Behaviour change: ari mcp, ari skills and ari setup are retired and exit 2 with RetiredCommand and the way forward; the CLI covers every MCP tool with the same JSON document, and the hooks and the AGENTS.md block carry what the skills taught. Behaviour change: ari install no longer takes --mcp, --skills or --scope, and ari install --json drops the mcp and skill rows and gains memory rows and the legacy-integrations and agents-md-skipped warnings. Behaviour change: the session-start hook always prints the next action, four fixed rules and four memory lines after the context pack or brief, also when the brief is off or Ariadne's state cannot be read, and the pre-compact sleep pass only warns when it fails. Behaviour change: installing the Claude Code hooks adds "autoMemoryEnabled": false to .claude/settings.json, with a receipt, so ari is the agent's one memory; uninstall takes it out while it is still false. ari doctor, ari install and bare ari name what ari 0.7 left behind, and ari uninstall --mcp --skills removes it byte for byte.
</details>

### 🪨 feat(atlas): merge the profiles commands, export to stdout with --out - and suggest the next command in help
**Packages:** `@r5n/atlas`

<details>
<summary>Description</summary>

  Atlas help now reads the configs it would use and suggests up to three likely commands for the current directory (atlas init without a config, atlas run <command> once default profiles exist), in text help under Suggested: and in atlas --help --json as suggestions; it never reads env or secret files. An export with no profile to apply now fails instead of writing an empty .env, and expected failures carry specific error tags. Behaviour change: atlas profiles list is now atlas profiles and atlas profiles show <name> is now atlas profiles <name>; the old forms exit 2 with _tag RetiredCommand and name the replacement, and the JSON documents are unchanged. atlas export --stdout is removed: use atlas export --out - (an unknown --stdout exits 2). atlas export --out=- used to write a file named -, and now prints the body to stdout; write that file with --out ./-. atlas init --force is removed: delete .atlas/config.json (or ~/.atlas/config.json) and run atlas init again; the refusal names the file. atlas export with no profile to apply now exits 1 with _tag AtlasNothingToExport instead of writing an empty file. atlas init below a directory that already holds a project Atlas config (not the global ~/.atlas/config.json) still writes its config and exits 0, and now warns on stderr that the ancestor's profiles are hidden from there down. Failures that used _tag Exit for an unknown profile, an inheritance cycle, an invalid config, an output that is not a regular file or an existing output now use AtlasUnknownProfile, AtlasProfileCycle, AtlasInvalidConfig, AtlasOutputNotFile and AtlasOutputExists with unchanged messages, and filesystem failures of init and export change from _tag Error with a raw message naming a temporary file to AtlasWriteFailed naming the requested path, with the original error as the cause. A lone - after any option that takes a value is now that value, so atlas run -p - and atlas export -p - exit 1 with AtlasUnknownProfile instead of exit 2, and --cwd - names a directory called -.
</details>

### 🪨 feat(argus): fold the command surface into run, report, init and config
**Packages:** `@r5n/argus` · `@r5n/ariadne`

<details>
<summary>Description</summary>

  Behaviour change: argus check becomes argus run --dry-run with the same JSON document plus skipped; argus verify --import <file> becomes argus report verify <file>; report evidence and report batch fold into report show and report export <n>; report html and report create --html become report export --html; report create loses --llm and --summary; config show becomes argus config --json; config preset add, question add, edit and remove become config preset <names...> and config question <group> [id] [--file] [--remove]; config set needs both its key and its value; preset upgrade and the comments and tests presets are gone. Every removed path exits 2 with RetiredCommand and a hint that names its replacement. argus --help groups run and report before init and config and suggests the next command from local state. A file that a grammar cannot parse is listed in skipped instead of failing the plan, and config, init, transport and report failures keep their causes. report export --html saves the verdict template for every check, and its --json result names that template as verdictFile beside path instead of writing it to stderr. Ariadne starts argus run --dry-run and argus report verify, and warns when argus skipped a changed file. Upgrade argus and Ariadne together: an older Ariadne starts argus check, which argus 0.7 rejects with exit 2 and RetiredCommand, and this Ariadne fails against argus 0.6 on the unknown run --dry-run option.
</details>

### 🪨 feat(sisyphus): fold the command surface into five commands with guided help
**Packages:** `@r5n/sisyphus`

<details>
<summary>Description</summary>

  Sisyphus now has five top-level commands: check, version, stone and roll, with init as an advanced command. sis stone takes stone ids with --merge, --delete, --message and --verbose and opens a picker in a terminal; version --from-pr --url replaces sis pr; roll --pr replaces sis actions release-pr; init --ci all|create-stone|release replaces sis actions init. Bare sis and sis --help suggest up to three next commands read from local files only, and roll --dry-run reports the changelog entry each file would receive.
  
  Behaviour change: the old paths (stone list, show, edit, merge and delete, pr, actions, actions init, actions release-pr and migrate) are retired and exit 2 with a hint naming the replacement; roll --preview, --keep and --no-commit, check --config and the stone -v alias are removed; the roll report drops the preview mode, the previewed status and the preview field; flag conflicts and invalid values of version, stone, roll and init exit 2 instead of 1. Regenerate CI workflows with sis init --ci all --yes.
</details>

### 🪨 feat(ariadne): merge the task and memory commands into ari task and ari memory
**Packages:** `@r5n/ariadne`

<details>
<summary>Description</summary>

  Behaviour change: Ariadne's top level shrinks to fifteen commands, with ari hook and ari scope as internal ones that help hides and installed hooks keep calling. ari task replaces new, list, show, ready, start and block: bare ari task lists, ari task <id> shows, and --new, --ready, --start (which readies a draft first) and --block choose the action. ari approve becomes the command for every decision that only a person makes, taking over resolve (--answer), amend (--contract --reason) and trust (--config with --yes or --revoke); --config --revoke now removes the record before it reads .ari/ and prints { action, environment, root }. ari memory replaces knowledge, sleep and snapshot with one mode flag (--search, --archive, --unarchive, --snapshot, --snapshots, --restore, --sleep), and ari verify --replay replaces replay. ari install absorbs ari init and the hooks group: a bare ari install without a terminal writes only .ari/config.json and the AGENTS.md block, --init is gone, --agent <names> --hooks and --git-hooks install or refresh hooks, and every install report gains agents and gitHooks, which replace hooks list and agents detect. Every removed path exits 2 with RetiredCommand and names its replacement. ari next --json now names ari task <id> --start, ari task --new and the answer form of ari approve. Bare ari and ari --help suggest up to three commands read from local files: what ari 0.7 left, the next step for the tasks here, then missing setup such as the AGENTS.md block, agent hooks, trust or Claude Code's auto memory. The before-shell hook denies every mode of ari approve, ari memory --restore and the people-only commands of older versions; the session-start rules and memory lines and the AGENTS.md block name the new commands, and agent-facing texts ask a person to accept a changed contract. ari hook no longer calls process.exit after a decision runs out of time: it stops the git processes it started and exits by itself. Text output says AGENTS.md block where it said ari block.
</details>

### 🪨 fix(ariadne): close the races and fail-open gaps that review confirmed
**Packages:** `@r5n/ariadne`

<details>
<summary>Description</summary>

  Behaviour change: ari run ends waiting, with exit 1 and no further agent turn, when only a person can pass the stage: every failing gate is an approval (or a review that falls back to one), or the contract or the gates changed after they were frozen. Its report gains reason (null when done, the question when blocked, what a person must do when waiting) and waitsFor (approval or contract). Behaviour change: ari run picks its task before it changes anything, refuses a blocked task that no worktree holds, checks the agent of every stage of the pack still ahead before it starts the task, finishes only the stage of the task it drives, and prints the warnings of the stages it finishes. Its prompt now says: under .ari/, edit only the task's design, and its contract only when the stage asks for it. Behaviour change: ari done and ari run keep a done result when the sleep pass after it fails: the failure becomes a warning, sleep is null and the exit code is 0. Behaviour change: ari verify runs the command that the contract declares under each recorded check or invariant name and no longer runs a command that only a record names. Behaviour change: ari scope --staged and ari verify pass with nothing to check in a checkout without .ari/, so the managed git hooks no longer block commits and pushes on branches from before ari was set up. New failure tags: FrozenGatesChanged for a contract or gates changed after they were frozen, TrustedCommandsChanged when the commands changed between showing them and trusting them (ari approve --config and the prompt before ari run or ari done now trust exactly what was shown), SleepInterrupted when a sleep pass or apply stops half way, and PromptTooLarge when an agent's prompt does not fit in one argument. ari task --start claims a task under a lock in the common git directory, so two worktrees can no longer hold one task. Records gain journalStats.foldedDigest, so a journal that outlives its fold is counted once. ari approve --answer writes its decision entry only together with the record and stores the answer note as promoted. Sleep passes and applies write their ledger entry before the change they record; notes, answers and applies choose knowledge ids under one lock; a pass that changed no knowledge entry no longer suggests --undo. The review prompt keeps within its 120 KB budget for large changes, an agent's {prompt} and {model} placeholders are replaced in one pass, ari's own writes during a review keep its verdict, and ari stops waiting for a reviewer's output a second after it exits. The before-shell hook asks about a redirection it cannot place; hook events other than permissions allow with a warning when they fail. ari install with an invalid configuration reports a failed configuration or routing row instead of stopping, ari uninstall drops receipts whose entries are gone, and ari doctor's hint for such a receipt is now the uninstall command. ari next gives a fix action for a held task whose contract or stage cannot be read.
</details>

### 🪨 Features
**Packages:** `@r5n/argus` · `@r5n/ariadne` · `@r5n/atlas` · `@r5n/cli-core` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

## 2026-12-07 - @r5n/hydra@2.0.1

**Packages**
- 🐛 `@r5n/hydra` 2.0.0 → 2.0.1

### 🪨 Documentation
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`53c9d23`](https://github.com/r5n-labs/clis/commit/53c9d23) docs(hydra): drop the removed legacy namespace from the schema descriptions (#163)
  <details>
  <summary>Details</summary>

  schema.json ships in the package and editors show its descriptions, but eight of them still named hydra legacy commands. Only descriptions change; no key or type does.
  </details>

</details>

## 2026-12-07 - @r5n/hydra@2.0.0

**Packages**
- 🚨 `@r5n/hydra` 1.1.7 → 2.0.0

### 🪨 Breaking changes
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`9cb44ae`](https://github.com/r5n-labs/clis/commit/9cb44ae) feat(hydra)!: make profiles the only model and add a supervisor (#158)
  <details>
  <summary>Details</summary>

  Pools never replaced a fleet of persistent macOS runners, so the pool
  model is removed and profiles are the only model. Profiles gain parallel
  create, start and stop with a wait for GitHub to show the runners online,
  a supervisor that restarts fallen runners and deletes stale registrations,
  a launchd or systemd service for it, and a rolling update in batches.
  
  Hydra keeps the config format of 0.13: only `alerts` and `desired` were
  added, so a 0.x fleet needs no migration beyond selecting its home.
  
  BREAKING CHANGE: every pool command and the pools and fleet sections of
  config.json are gone, and `hydra legacy <command>` is now `hydra
  <command>`, with `hydra legacy halt` as `hydra stop`. `hydra create`
  reports registration failures in the result document (`failed[]`) instead
  of an error document. The alert queue moves to version 2 and the alert
  reasons are alert-undelivered, runner-crash-loop, runner-down,
  runner-offline, sink-stopped and test.
  </details>

</details>

## 2026-12-07 - @r5n/ariadne@0.7.0

**Packages**
- ✨ `@r5n/ariadne` 0.6.5 → 0.7.0

### 🪨 Features
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`4f35d26`](https://github.com/r5n-labs/clis/commit/4f35d26) feat(ariadne): add ari setup (#155)
  <details>
  <summary>Details</summary>

  * feat(ariadne): add the person-only ariadne-setup skill
  
  A person who types /ariadne-setup in Claude Code gets a guided session that
  reads the project, asks what the tests and checks are, and proposes
  .ari/config.json edits and at most two project skills. The skill is text. It
  writes nothing itself, and its steps keep the person in charge: they edit the
  trusted keys, run 'ari trust' and approve every project skill before it is
  written.
  
  The skill carries disable-model-invocation: true, so Claude Code starts it only
  when a person types it. ari installs it for Claude Code alone: Gemini CLI has
  no such mode, and Codex CLI and Cursor were not checked, so a "person only"
  skill there would be a false label. SkillDefinition gains optional personOnly
  and agents, and skillsFor(agent) replaces SKILLS in every install, status,
  uninstall, self-check and planning path, so the skill counts are seven for
  Claude Code and six for the other agents. 'ari skills install --agent codex
  --skill ariadne-setup' is a usage error that names the agents that get it.
  'ari skills list --json' gains an agents field on each skill.
  
  The skill-twice warning now names the skill that one copy holds and the other
  does not, because the Claude copy and the Codex copy are no longer identical.
  
  Existing Claude Code installs report ariadne-setup as missing until
  'ari skills install' is run again: 'ari doctor' warns with exit 0 and
  'ari install --check' exits 1.
  
  * feat(ariadne): add ari setup
  
  'ari setup' starts Claude Code on /ariadne-setup, the person-only skill, so
  that a person can tune ari to a repository's tests and checks with the model
  proposing and the person deciding. 'ari init' and 'ari install' name it as the
  next step when they wrote the skill for Claude Code.
  
  The launcher treats the repository as untrusted until the person trusts the
  folder. It refuses without a terminal, without .ari/config.json, when Claude
  Code would hide skills (CLAUDE_CODE_SIMPLE, CLAUDE_CODE_SAFE_MODE or
  CLAUDE_CODE_RESTRICTED), when ari or claude is missing from the absolute
  entries of PATH, when claude resolves to a path inside the repository, and when
  the skill that Claude Code would load is not byte for byte the one that ari
  installs. It starts claude with a fixed argv that never comes from
  configuration: manual permission mode, --strict-mcp-config, and a --settings
  JSON that blanks ARI_TRUST_CONFIG (a project's own settings could otherwise
  set it), denies reading env and key files and editing .ari/ and the settings
  files, and denies the commands that only a person runs. The session gets
  the caller's environment minus ARI_TRUST_CONFIG and a PATH of absolute entries
  only. ari ignores SIGINT while the session runs, forwards SIGTERM and SIGHUP,
  and exits with claude's code, or 128 plus the signal number.
  
  The deny rules are best effort, because Claude Code matches the command text
  as written. The report that ari prints when the session ends is the check that
  does not depend on them: it compares the git hooks and config, the settings,
  the skills, commands and agents, the instruction files, .mcp.json and .ari/
  before and after, flags front matter keys that act without asking, shows
  paths with every control character escaped, and says how much it could not
  compare instead of reporting no change.
  
  A rule for 'ari setup' joins the shell hook, which protects repositories that
  have the hooks installed. settingsText now refuses a settings file that is not
  a regular file, which also stops 'ari doctor' and 'ari install' from hanging on
  a settings file that points at a pipe.
  </details>

</details>

## 2026-12-06 - @r5n/ariadne@0.6.5

**Packages**
- 🐛 `@r5n/ariadne` 0.6.4 → 0.6.5

### 🪨 Bug fixes
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`542118e`](https://github.com/r5n-labs/clis/commit/542118e) fix(ariadne): harden the trust listing and the review copy (#153)
  <details>
  <summary>Details</summary>

  * fix(ariadne): show what a person approves exactly as it runs
  
  Write control, format and line or paragraph separator characters in the commands that `ari trust` and its prompt list as `\uXXXX` escapes, indent the further lines of a multi-line command under its entry, and say under each agent command how a model name reaches it.
  
  The listing is what a person reads before approving, so it should show all of what runs. `--json` and the digest keep the strings as the configuration holds them.
  
  * fix(ariadne): keep the configuration of a reviewed change away from its reviewer
  
  Prepare the temporary copy that a review agent works in so that the change under review does not configure the reviewer:
  
  - give agent settings, hooks, MCP servers and skills a `.ari-withheld` suffix, leave `.env` and `.env.*` files out, and keep the base version of touched instruction files, the files that they import with `@` and package manager or runtime settings files such as `.npmrc` and `bunfig.toml`;
  - run the reviewer in a git repository of its own that reads the objects of yours, so that it does not reach back into the checkout;
  - run the git commands of ari in the copy without hooks and filters, and look programs up through absolute `PATH` entries only;
  - add `--strict-mcp-config` to the Claude Code review preset and refuse a temporary directory inside the repository;
  - hash the copy and your working tree without hooks and without inherited git location variables, so that the check that the reviewer changed nothing describes the copy.
  
  `SECURITY.md` and the reference say what the copy holds and what stays with the user's own settings.
  </details>

</details>

## 2026-12-05 - @r5n/argus@0.6.6, @r5n/ariadne@0.6.4, @r5n/atlas@0.7.7, @r5n/cli-core@0.7.7, @r5n/hydra@1.1.7, @r5n/sisyphus@0.15.7, @r5n/tools@0.5.6

**Packages**
- 📦 `@r5n/argus` 0.6.5 → 0.6.6
- 🐛 `@r5n/ariadne` 0.6.3 → 0.6.4
- 📦 `@r5n/atlas` 0.7.6 → 0.7.7
- 🐛 `@r5n/cli-core` 0.7.6 → 0.7.7
- 🐛 `@r5n/hydra` 1.1.6 → 1.1.7
- 🐛 `@r5n/sisyphus` 0.15.6 → 0.15.7
- 🐛 `@r5n/tools` 0.5.5 → 0.5.6

### 🪨 Bug fixes
**Packages:** `@r5n/ariadne` · `@r5n/cli-core` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

- [`ebc03e1`](https://github.com/r5n-labs/clis/commit/ebc03e1) fix: repair what the first Linux test run found (#149)
  <details>
  <summary>Details</summary>

  Run the test suite on Linux in CI and fix what it found.
  
  - core: finish an interactive menu cleanly when its terminal goes away.
  - ariadne: allow a hooked command to write to its own output streams.
  - hydra: report toolchain findings in the same order on every file system.
  
  The other failures were test assumptions. The launcher check gains one more Bun release and a behavioural test.
  </details>

</details>

## 2026-12-05 - @r5n/argus@0.6.5, @r5n/ariadne@0.6.3, @r5n/atlas@0.7.6, @r5n/cli-core@0.7.6, @r5n/hydra@1.1.6, @r5n/sisyphus@0.15.6, @r5n/tools@0.5.5

**Packages**
- 🐛 `@r5n/argus` 0.6.4 → 0.6.5
- 🐛 `@r5n/ariadne` 0.6.2 → 0.6.3
- 🐛 `@r5n/atlas` 0.7.5 → 0.7.6
- 📦 `@r5n/cli-core` 0.7.5 → 0.7.6
- 🐛 `@r5n/hydra` 1.1.5 → 1.1.6
- 🐛 `@r5n/sisyphus` 0.15.5 → 0.15.6
- 🐛 `@r5n/tools` 0.5.4 → 0.5.5

### 🪨 Update the launcher line that starts the CLI
**Packages:** `@r5n/ariadne` · `@r5n/hydra` · `@r5n/sisyphus`



### 🪨 Build
**Packages:** `@r5n/argus` · `@r5n/atlas` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

- [`a531269`](https://github.com/r5n-labs/clis/commit/a531269) build(tools): update the launcher line of every CLI (#150)
  <details>
  <summary>Details</summary>

  Every published CLI starts through the same launcher line. It already names the Bun config file; name the environment file the same way, check the built launchers on Linux and state the oldest Bun release argus runs on.
  </details>

</details>

## 2026-12-05 - @r5n/sisyphus@0.15.5

**Packages**
- 🐛 `@r5n/sisyphus` 0.15.4 → 0.15.5

### 🪨 Bug fixes
**Packages:** `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`528485c`](https://github.com/r5n-labs/clis/commit/528485c) fix(sisyphus): finish dry runs with uninitialised submodules and report stone deletion errors (#147)
  <details>
  <summary>Details</summary>

  * fix(sisyphus): finish the npm dry run when a submodule is not initialised
  
  Git run in a directory at a gitlink path that holds no repository of its
  own climbs to the enclosing one and lists that gitlink as "./". The
  walkers that descend into every gitlink resolved the entry to the
  directory they were already in and recursed for ever, so
  `sis roll --dry-run --npm` never returned after `git submodule deinit`,
  in a plain clone or in a new worktree.
  
  The walkers now skip that self entry, and the dry run reports the refusal
  the real roll already gives.
  
  * fix(sisyphus): report why a stone file could not be deleted
  
  On Bun, `rm` with `force` describes a failed removal in terms of its own:
  EFAULT when a parent of the stone is a file, ERR_FS_EISDIR when the path
  is a directory. Neither says what the file system refused.
  
  Deleting a stone unlinks the file again, ignores only a missing one and
  passes every other error through unchanged.
  </details>

</details>

## 2026-12-05 - @r5n/argus@0.6.4, @r5n/ariadne@0.6.2, @r5n/atlas@0.7.5, @r5n/cli-core@0.7.5, @r5n/hydra@1.1.5, @r5n/sisyphus@0.15.4, @r5n/tools@0.5.4

**Packages**
- 🐛 `@r5n/argus` 0.6.3 → 0.6.4
- 🐛 `@r5n/ariadne` 0.6.1 → 0.6.2
- 🐛 `@r5n/atlas` 0.7.4 → 0.7.5
- 🐛 `@r5n/cli-core` 0.7.4 → 0.7.5
- 🐛 `@r5n/hydra` 1.1.4 → 1.1.5
- 🐛 `@r5n/sisyphus` 0.15.3 → 0.15.4
- 🐛 `@r5n/tools` 0.5.3 → 0.5.4

### 🪨 Refactoring
**Packages:** `@r5n/cli-core` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/ariadne` · `@r5n/argus` · `@r5n/atlas` · `@r5n/tools`

<details>
<summary>Commits (6)</summary>

- [`ef7bb9c`](https://github.com/r5n-labs/clis/commit/ef7bb9c) refactor(core): share the optional text read and lock metadata parsing (#145)
  <details>
  <summary>Details</summary>

  * refactor(sisyphus): parse write lock metadata through core's attempt helpers
  
  Three blocks assigned null on a parse or read failure. attempt and
  attemptAsync give the same absent value to the same checks, and the two
  metadata records are compared field by field from their own keys.
  
  * refactor(core): read optional text files through one helper
  
  Six places read a file and treated only "no such file" as absent, each
  with its own try block. readTextIfPresent and readTextIfPresentSync in
  cli-core do it once; every other failure is still thrown unchanged.
  </details>
- [`4204d43`](https://github.com/r5n-labs/clis/commit/4204d43) refactor(ariadne): share install, store and config helpers (#142)
  <details>
  <summary>Details</summary>

  * test(ariadne): register the per-test repository through one helper
  
  Forty-six test files carried the same nine lines: a module-level `let repo`,
  a `beforeEach` that assigns it and an `afterEach` that disposes it. The new
  `perTestRepo` helper registers both hooks and returns a getter-backed view of
  the current repository, so each file declares its fixture in one line and
  keeps using `repo.root`, `repo.write` and the rest unchanged.
  
  The helper is not called `useRepo` because Biome's React hook rules flag any
  `use*` call outside a component. Files whose `afterEach` does more than
  dispose the repository, or that restore environment variables around it, keep
  their own hooks so that the disposal order does not change.
  
  * test(ariadne): build the expected run turns with one helper
  
  Six expectations in run.test.ts spelled out the same nine-line turn object and
  differed by at most three fields. The `turn` helper holds the defaults, so
  each expectation names only what the scenario changes. The assertions still
  compare the whole `turns` array, so the JSON contract is pinned as before.
  
  * refactor(ariadne): derive the status and event unions from their value lists
  
  TaskStatus, HistoryType and JournalEventType were each written twice: as a
  type union in domain/types.ts and as a value array in the record schema, and
  the task statuses a third time in documents.ts. The types now derive from the
  arrays, which live next to them, so a new status or event type is added in one
  place. Element order is unchanged, so the "must be one of" messages are
  byte-identical.
  
  The gate kinds stay as they are: the record schema lists them in storage
  order while domain/packs.ts derives its list from the reader table, and
  sharing one list would reorder the corrupt-record message.
  
  * test(ariadne): start the bugfix-pack scenarios through one helper
  
  All seven bugfix-pack tests built the same regression-probe contract and then
  started the task. The `startBugfix` helper takes the title and the probe
  command, with overrides for the scope and invariants that two scenarios need,
  so the tests show only what differs between them. Each test still asserts the
  same gate details, worktree cleanup and symlink handling.
  
  * refactor(ariadne): take the failure exit code from cli-core in services
  
  Eight service modules declared their own constant with the same value.
  
  * refactor(ariadne): build the hooks installer on ManagedFile
  
  The hooks installer carried its own copy of the algorithm that
  integrations/managed-file.ts already runs for MCP servers and skills:
  keep the original text in a receipt, restore it byte for byte when the
  file is unchanged, and strip only ari's entries otherwise. Describe the
  settings file as a ManagedFile instead and let installManagedFile,
  removeManagedFile and uninstallManagedFile do the work.
  
  The doctor receipt check and the uninstall preview now reach hooks the
  same way as the other two kinds, which removes the hooks special case
  and the second disk read from the receipt check. The receipt store name
  is passed explicitly everywhere, so its hidden default goes away. The
  installed bytes, receipts and every report are unchanged.
  
  * refactor(ariadne): inline the MCP command factory
  
  integrationCommands was a generic factory with one caller, so the
  Integration interface, its two helper types and the generic parameters
  only described a single command. Write the three MCP subcommands
  directly in mcp.ts, shaped like skills.ts, with the descriptions and
  examples moved verbatim so the help JSON is unchanged.
  
  * refactor(ariadne): use core's failure exit code
  
  Thirteen command and service files each declared their own
  FAILURE_EXIT_CODE = 1, a copy of the constant that cli-core already
  defines and now exports. Import it instead so the exit code has one
  definition.
  
  * refactor(ariadne): reuse InstallFlags and flagAnswers in the install command
  
  RerunFlags repeated the twelve optional fields of InstallFlags, and
  noChoices wrote out the all-undefined FlagAnswers that flagAnswers({})
  already returns. Use the existing type and call the existing function.
  
  * refactor(ariadne): share agent and kind flag parsing between install and uninstall
  
  ari uninstall re-implemented the --agent list parsing of ari install
  and built the same set from --hooks, --mcp, --skills and --git-hooks.
  Export parseAgents and kindFlags from the install answers and name the
  command in the error message, which keeps the text of both messages
  byte for byte.
  
  * refactor(ariadne): preview installs through the shared overlay view
  
  install/apply.ts kept its own FileView and a fileView(mode) factory
  whose write was a no-op in apply mode, which never touches the view at
  all: every apply branch writes through the installers directly. The
  overlayView that uninstall already uses gives the same preview
  behaviour, so drop the local type and factory.
  
  * refactor(ariadne): remove single-use forwarders and an unused option bag
  
  checkMcpServer only forwarded to handshake, and both of its callers
  passed the same five-second timeout that self-check already declares, so
  the function now is the handshake and takes no timeout. selfCheck lost
  the options parameter that no caller passes, scopeOf and receiptScopes
  were one-line wrappers with a single use, revokeTrust only called
  removeTrustRecord, and resume carried a synchronous and an asynchronous
  copy of the same quiet-on-Exit guard; one guard that accepts both is
  enough.
  
  * refactor(ariadne): keep one pad and one set of column widths for the renderers
  
  doctor-render and install-render each defined the same pad function, and
  install-render and uninstall-render each declared ACTION_WIDTH and
  FILE_WIDTH. The table columns of the two commands must line up, so
  export a single copy of each and import it where it is used.
  
  * refactor(ariadne): declare the install action sets once
  
  The created/updated/unchanged and created/updated action sets were
  spelled out in five places across the install planner, applier,
  self-check and the command renderers. Declare both next to the planner
  that owns the target actions and import them.
  
  * refactor(ariadne): import the block marker and config path instead of copying them
  
  install/state.ts and install/self-check.ts each repeated the AGENTS.md
  block marker that agents-md.ts defines, and self-check repeated the
  config path that store.ts exports. Export the marker and import both.
  The block text is untouched.
  
  * refactor(ariadne): share the failed-row hint between install and uninstall
  
  install/apply.ts and uninstall/execute.ts each had a hintOf that
  returned an Exit's own hint or a retry hint, differing only in the retry
  text. Export one that takes the retry text. The two required() helpers
  stay apart because their messages differ and can reach a failed row.
  
  * refactor(ariadne): format caught errors with core's errorMessage
  
  Seven sites in the hooks, install and doctor modules spelled out
  error instanceof Error ? error.message : String(error), which is
  errorMessage in cli-core. Use it so there is one rule for the text of a
  caught error.
  
  * refactor(ariadne): share the git exit codes between the hooks and repo modules
  
  hooks/git.ts, hooks/write-policy.ts and hooks/projects.ts each declared
  the SUCCESS, FATAL and CONFIG_UNSET exit codes that services/repo.ts
  already defines for the same git commands. Export them from repo.ts and
  import them. NOT_IGNORED stays local because only the hooks use it.
  
  * refactor(ariadne): drop the one-line forwarders from the document layer
  
  Six functions in documents.ts only returned another service call with the
  same type. Commands and MCP tools now call that service, and documents.ts
  keeps the documents it actually shapes.
  
  * refactor(ariadne): read the journal through one reader
  
  Finishing a stage parsed the journal with its own copy of the line filter.
  It now flattens journalBatches, which skips the same blank, corrupt,
  invalid and foreign-task lines.
  
  * refactor(ariadne): derive config field paths from the field names
  
  Each optional field repeated its own name in a default lookup and in the
  path of its error message. One reader per section builds both, so the
  messages stay the same and the names appear once.
  
  * test(ariadne): pin the entry id fallback for words without a slug
  
  Resolving a task now allocates its decision through the same helper as notes, so the fallback to the entry kind needs a test of its own.
  
  * refactor(ariadne): share the clock, entry paths and entry creation
  
  Eight modules declared the same system clock, two built the same knowledge
  entry path, two extracted context ids from a journal and two installers
  wrapped their own builder only to export it. Resolving a task now creates
  its decision through createEntry, which also retries an id that another
  process takes first instead of failing.
  
  * test(ariadne): pin the type error of review.command
  
  The field's path is now built from the section and key names, and no test
  noticed a wrong review section in this message.
  </details>
- [`5f82b0b`](https://github.com/r5n-labs/clis/commit/5f82b0b) refactor(hydra): share driver, command and schema helpers (#141)
  <details>
  <summary>Details</summary>

  * test(hydra): pin tool timeout counting and output redaction for both slot drivers
  
  The tart driver had no hung-call test, and nothing pinned that a secret is
  redacted from the tool's stdout, or that a failure keeps only the last ten
  stderr lines. The container and tart tools carry the same logic twice, so
  pin it for both before the two copies are merged.
  
  * refactor(hydra): run both slot driver tools through one tool runner
  
  The container and tart tools carried the same call body twice: argv guard,
  stdin secret zero-fill, spawn failure as a typed missing error, the count of
  timeouts in a row, output redaction and the stderr tail of a failure. Move it
  into createToolRunner, which takes the driver's own error class, and keep each
  tool to its types, limits and (for tart) the detached launch.
  
  The three-timeouts threshold becomes one constant instead of two, and the
  tart-only TartCall, TartOutput and unused failure exports go with the copy.
  Redaction, error text and counting are unchanged and pinned by the tool and
  hung-call tests.
  
  * refactor(hydra): drop the field-by-field copies after scale set schema parsing
  
  banditypes' object() already builds a new object from the schema keys only,
  and the count, text and label parsers never yield undefined, so mapping the
  statistics, job base and label results into identical literals copied
  objects that were already fresh. A 60000-case comparison of the old and new
  schemas (extra keys, nulls, wrong types, key order) found no difference.
  Pin that job messages carry no unknown wire fields such as messageType.
  
  * refactor(hydra): share the slot drivers' polling, host figures and control stripping
  
  The container and tart drivers each declared the same not-ready polling
  loop, the same unresponsive host finding, the same MiB/GiB figures for host
  capacity and the same control-character regex (a fourth copy sat in the
  slot log writer). Keep one of each in drivers/shared.ts and tool-runner.ts;
  the drivers pass their own error class, so error text is unchanged.
  
  * refactor(hydra): keep one runner release table and one no-content parser
  
  The poll demand source and the REST registrations each declared the same
  map from a runner deletion to a release, and the runner and runner group
  modules each declared the same no-content schema. Export one of each next
  to the type or schema it belongs with.
  
  * refactor(hydra): read golden and image records through one trusted reader
  
  The golden and image record modules each held the same ownership and mode
  check and the same loop that lists the .json files of a trusted directory,
  skips untrusted files and drops records that fail to parse or validate.
  Keep the check and the loop in images/trusted.ts and let each module pass
  only its own schema and validity rules. A probe over trusted, writable,
  symlinked, malformed and unpinned records returned the same results from
  the old and new readers.
  
  * test(hydra): pin that the demand clock's sleep wakes on abort
  
  Nothing failed when the sleep ignored its signal, so a loop could outlive
  its supervisor by a whole interval. Pin the contract before the sleep moves
  onto the platform timer.
  
  * refactor(hydra): sleep on the platform timer in the demand clock
  
  abortableSleep hand-rolled a promise with a timer and an abort listener.
  timers/promises does the same, clears its timer on abort and rejects with
  AbortError, which is swallowed so the sleep still resolves on abort and
  never rejects. Probed under Bun for a pre-aborted signal, an abort mid-sleep,
  a full sleep, listener cleanup and out-of-range delays.
  
  * refactor(hydra): use core's attempt helpers where a catch only returns a fallback
  
  Twelve try/catch blocks in the drivers, images, providers and ledger schema
  existed only to turn a throw into undefined, null, false or a default, and
  the container inventory carried its own copy of attempt under the name
  safely. Run them through attempt and attemptAsync from @r5n/cli-core; every
  guarded expression is the one the old try block held, so what is caught is
  unchanged.
  
  * refactor(hydra): read error codes and messages through core's helpers
  
  Twenty NodeJS.ErrnoException casts, four (error as Error).message casts and
  ten copies of the instanceof-Error message ternary sat in the drivers, host,
  github, images, providers and supervisor modules, while some files already
  used core's errorMessage. Use hasErrorCode, errorCode and errorMessage
  everywhere in those directories (the scale set transport stays as ported).
  For every thrown Error the results are the same; a non-object throw now
  reads as no code instead of raising a TypeError from the cast. The local
  response reader in the GitHub client is renamed responseMessage to free the
  name.
  
  * test(hydra): share one failure helper across the six test files that wrote their own
  
  Six files each declared an async failure function that awaits a promise and
  returns its rejection; three narrowed with instanceof and three cast. Add
  failureOf(kind) in tests/helpers and build each file's failure from it, so
  the cast copies now check the error class as well. A promise that resolves
  or rejects with another class fails with a message naming the class.
  
  * test(hydra): keep the fake tools' call log, state update and shim in fake-state
  
  The container, tart and pfctl fakes each wrote the same call-log reader, the
  same exec shim for the bun script, and (container and tart) the same locked
  read-change-write update, and pfctl had its own load and save beside the
  shared ones. Grow fake-state with readCalls, writeShim and an update from
  stateFiles, give stateFiles a file name so pfctl can use it, and keep the
  pfctl update unlocked as before.
  
  * test(hydra): build the cleanup options once for the eight performCleanup calls
  
  Each call spelled out the same seven option lines; only entries, targets and
  the dry-run flag differed in most. A local clean helper holds the defaults
  and each test passes what it changes. Names and assertions are unchanged.
  
  * test(hydra): table the tailLines and formatFileSize cases
  
  Five tailLines tests and three formatFileSize tests each held one or two
  assertions. Move the same inputs and expected values into two test.each
  tables; every case keeps its name.
  
  * test(hydra): build the repeated pool plan and runner archive fixtures once
  
  poll-priority built the same tart pool plan in two tests, and
  runner-lifecycle packed the fake runner download into an archive with the
  same six lines in two tests. Name each as a local helper.
  
  * refactor(hydra): use core attempt helpers for the swallow-and-return-undefined wrappers
  
  Thirteen functions repeated the same try, return, catch, return undefined
  shape. They now call attempt or attemptAsync from the framework, which
  catches everything exactly as before. Three single-use wrappers are inlined
  and the two registration key parsers share urlScopeKey.
  
  * test(hydra): build the CLI test environment in one helper
  
  Ten command tests rebuilt the same HOME, HYDRA_HOME and NO_COLOR environment
  around runHydra. hydraEnv now builds it, with overrides for the few variables
  a suite needs.
  
  * test(hydra): pin the hints that command failures print
  
  Fifteen command sites turn a typed failure into an Exit with a hint, and
  nine of those hints had no test: a damaged guard record or ledger, too many
  scale-set pools for the host daemon, a failed image build, a refused scale
  set lookup or deletion, unusable Discord settings, promote refusals, pool
  setting help and install script errors. Pinning them first lets the sites
  move to one helper without changing what the operator reads.
  
  * refactor(hydra): convert typed failures to exits through one helper
  
  Sixteen command sites caught one error type and rethrew it as an Exit with a
  hint, each in its own try and catch. exitOn and exitOnAsync take the error
  type, the hint (or a function of the error) and the work, and pass every
  other error through untouched. The sites that caught any error now name
  Error, which removes their casts, and the ledger repair hint is shared.
  
  * test(hydra): share the prune image and slot log fixtures
  
  prune.test.ts and prune-command.test.ts wrote the same image record and slot
  log builders, differing only in the clock they aged files against. One
  helper takes that clock, and the tempHome wrapper that only returned
  tempRoot goes.
  
  * test(hydra): pin the refusal and hint of profile remove and cleanup --work
  
  Both texts were written by their own confirmation blocks and no test read
  them, so folding the blocks into the shared consent helper could have
  changed what an operator sees off a terminal.
  
  * refactor(hydra): let consented take the hint and test the terminal through core
  
  Three commands kept their own copy of the not-on-a-terminal check, the usage
  error and the confirm prompt. consented now takes the refusal and the hint,
  asks core's canPrompt whether a terminal is available and covers them, so the
  duplicate hasTerminal goes. The texts are unchanged.
  
  * test(hydra): pin the dry-run summaries of drain, deregister and wipe
  
  Only the reconcile summary was read by a test, so four near-identical
  blocks could not be merged without risking the other three texts.
  
  * refactor(hydra): share the empty, dry-run and consent steps of the fleet commands
  
  Deregister, wipe, drain and reconcile each repeated the same three steps: say
  there is nothing to do, preview under --dry-run, then ask for consent, with
  the result document written on each early exit. proceedWith takes the count
  and the command's own texts, so every message stays as it was.
  
  * test(hydra): pin the unreachable daemon hint of net verify
  
  host status was the only command whose failure to reach the daemon was read
  by a test, though net verify prints the same hint through its own copy.
  
  * refactor(hydra): ask the host daemon through one function
  
  host status and net verify each connected, queried, closed the client and
  turned a client failure into the same hint. askHost does it for both, the
  socket flag is declared once, and the budget flag now lives beside the
  budget reader that host serve, host-budget and net print already share.
  
  * refactor(hydra): keep one stop signal promise for serve and host serve
  
  Both commands carried the same signal list and the same promise that resolves
  on the first SIGINT or SIGTERM and unregisters both handlers.
  
  * test(hydra): declare the exit code and file mode constants once
  
  Eighteen command tests redefined SUCCESS, FAILURE, USAGE, EXECUTABLE_MODE or
  PRIVATE_FILE with the same values. They now come from the CLI test helper
  that most of them already import. Tests of the supervisor, drivers, GitHub,
  providers, host and images keep their own copies.
  
  * test(hydra): drop the refusal unit test that prune --yes already covers
  
  The image remover refusal text is asserted at the CLI boundary, in the text
  and in the JSON failure detail. The unit test restated the same string, and
  the remover shim no longer needs an exit code parameter.
  
  * refactor(hydra): read error codes and messages through core instead of casting
  
  Twenty places cast a caught value to Error or ErrnoException to read its
  message or code. They now use errorMessage, errorCode and hasErrorCode, which
  accept any thrown value. The Discord timeout code is left alone: it reads a
  numeric DOMException code that errorCode would turn into a name.
  
  * test(hydra): pin the no-profile refusal of reconcile, cleanup and remove
  
  Only status and profile list had their refusal read by a test, so the five
  copies of it could not be merged without risking the other commands.
  
  * refactor(hydra): name the no-profile refusal once and drop the connectFleet forwarder
  
  Five commands wrote the same no-profiles exit, and connectFleet only called
  githubConnection. requireProfiles holds the refusal and its callers use
  githubConnection directly. The helpers left alone are the two ownProfile
  copies, whose shared import would cost more lines than it saves.
  
  * refactor(hydra): validate whole numbers through one schema module
  
  The safe positive integer check was written out in a dozen files and the
  bounded form twice. One definition keeps the rule in one place.
  
  * test(hydra): pin the refusal of unsafe tart provisioning values
  
  The provisioning script quotes DNS servers and layout values into a root
  shell script. Nothing failed if that check disappeared, so pin it before
  the two guest renderers share it.
  
  * test(hydra): take the driver suites' temporary roots from cli-core
  
  Five suites and two fake tools each made their own temporary directories
  and removed them by hand. The fake tools now receive their root, so one
  factory owns creation and removal. No driver canonicalises paths, so the
  factory's real paths do not change what these suites exercise; job-hooks,
  legacy-fleet and the runner fleet fixture keep their own directories for
  that reason.
  
  * test(hydra): keep the error type pinned for an image tool that refuses
  
  The dropped refusal unit test was the only one that checked this path
  rejects with PruneError. It is a second row of the cannot-start test.
  </details>
- [`66a057c`](https://github.com/r5n-labs/clis/commit/66a057c) refactor(argus): memoise lookups with the built-in map upsert (#140)
  <details>
  <summary>Details</summary>

  * refactor(argus): import the failure exit code from cli-core
  
  Five modules redeclared the same literal 1 that cli-core now exports as
  FAILURE_EXIT_CODE, so a change to the framework value would have left them
  behind. Importing it removes the copies and keeps the exit codes identical.
  
  * refactor(argus): memoise GDScript lookups with getOrInsertComputed
  
  The adapter wrote the same get, build, set, return sequence and the same
  group-into-arrays loop in a dozen places. Map.prototype.getOrInsertComputed
  and Map.groupBy, both available in the Bun 1.4.5 floor, express each in one
  expression, and the index builders stop copying an array on every insert.
  Creation order, stored values and every performance counter stay the same.
  
  * refactor(argus): memoise TypeScript lookups with getOrInsertComputed
  
  The TypeScript adapter repeated the get, build, set, return sequence and the
  group-into-arrays loop across the extractor, source facts, module index,
  reference graph and render order. Map.prototype.getOrInsertComputed,
  getOrInsert and Map.groupBy replace each with one expression, and the local
  interned helper goes with them.
  
  ExpressionReader.read keeps its explicit lookup: it recurses through
  interpret, and routing it through the built-in adds native frames that cut
  the member-chain depth the extractor survives from about 12,500 to about
  4,700. Every other converted site is a leaf, so no recursion limit moves.
  
  * refactor(argus): memoise evidence, payload and project lookups with getOrInsertComputed
  
  The context builder, analysis registry, project file helpers, payload sizing,
  context fingerprints, Godot attachment lookup and translation index all
  hand-wrote the same cached-lookup and group-into-arrays sequence. Each now
  uses Map.prototype.getOrInsertComputed; the translation index drops its
  private append helper.
  
  Only sites that never store undefined behind a truthiness test were
  converted, and the viewer-reachable report modules are left alone. Cache
  keys, stored values and prompt bytes are unchanged.
  
  * test(argus): run stock answers through the fixture evaluate helper
  
  Ten tests hand-built a ReviewRunner and RequestBatcher to answer every
  question with the stock response, which tests/helpers.ts already does in
  fixture().evaluate. The tests keep asserting on the same plan object, so
  they still fail when a run saves no answers; the unused imports go too.
  
  * test(argus): count calls in performance tests with spyOn
  
  The performance tests patched prototypes and JSON.stringify by hand, saving
  the original, counting and restoring in each installer. spyOn gives the same
  counts through mock.calls, so the four installers in gdscript-scaling, the
  resolver patch in typescript-scaling and the parser patch in parse-reuse
  become one counting helper and spy calls. spyOn cannot wrap the web-tree-sitter
  navigation accessors, so that wrapper moves once into tests/navigation-reads.ts
  and is shared by the GDScript and TypeScript comment-run tests.
  
  Every counter and threshold is unchanged: printing the counts before and
  after the conversion gives identical values for all eleven readings.
  
  * test(argus): build choice question fixtures with one helper
  
  Eighteen call sites wrote the same parseQuestion object literal, with type
  fixed to choice and the question text, criteria and optional settings
  varying. A choiceQuestion helper in tests/helpers.ts takes those strings
  unchanged, so context fingerprints, cached answers and snapshot texts do not
  move, and the local sharedQuestion helper in context-sharing delegates to it.
  Tests that assert the defaults or the validation errors keep their raw
  literals.
  
  * test(argus): share the unresolved-expression assertion in the reference tests
  
  Seven assertions spelled the same flatMap, some and includes chain over
  three to five formatted lines. A local mentions helper keeps the substring
  match and the true expectation, so each test still fails when its
  unresolved note is not recorded.
  
  * test(argus): run the two cache-invalidation regressions from one table
  
  The callback shadowing test and the parameter-default test wrote the same
  helper, evaluated, rewrote the helper and asserted invalidation, differing
  only in the entry source and the title. A test.each table keeps both entry
  sources and both titles, and each row still fails when the changed helper
  evidence is missing from the context.
  
  * refactor(argus): share the research context between the two benchmark cases
  
  research-spending and research-meaningful carried the same fifteen-line test
  and related-file literal. One constant now feeds both, and the serialised
  case list hashes identically before and after, so benchmark requests and
  their cached response names do not change.
  
  * refactor(argus): replace the stateless standalone runtime class with a constant
  
  StandaloneRuntime had three methods that return undefined and one
  construction site. A single frozen-shape object satisfies ScriptRuntime and
  is shared by every standalone adapter, since it holds no state.
  
  * refactor(argus): read the review identifier directly in the results table
  
  resultKey only returned item.reviewId. The viewer test line that mapped it
  repeated the reviewId uniqueness assertion directly above it, and that
  assertion still fails when two results share a review identifier.
  
  * refactor(argus): measure serialised JSON with one shared helper
  
  GDScript class sources, Godot resource contexts and the TypeScript reference
  graph each declared the same Buffer.byteLength(JSON.stringify(...)) wrapper,
  and the context builder, payload sizing and architecture overview spelled it
  inline. A jsonBytes helper in src/analysis, a layer every adapter may import,
  replaces them. It still calls JSON.stringify once per measurement, so the
  performance counters do not move.
  
  * test(argus): pin that same-named results keep separate table rows
  
  Inlining the result key removed the only check that two entries with one
  display name get different row keys; keying rows by target passed every
  test.
  </details>
- [`a1c5747`](https://github.com/r5n-labs/clis/commit/a1c5747) refactor(sisyphus): drop dead release surface and share test fixtures (#139)
  <details>
  <summary>Details</summary>

  * test(sisyphus): change into the fixture root inside the release fixture factory
  
  Every test that used the factory called process.chdir on the root straight
  after setting the fixture up, and the factory already restores the original
  working directory after each test. Owning both halves in the factory removes
  sixty-eight copies of the line.
  
  * test(sisyphus): add a commitPaths helper for the release fixtures
  
  The fifty-odd git add and git commit pairs that put fixture packages and
  config edits under version control differ only in the paths and the message.
  One helper stages the paths and commits with hooks skipped, as the fixture
  already disables hooks.
  
  * test(sisyphus): use the shared temp directory and repository helpers in the ledger tests
  
  Four ledger test files each copied a mkdtemp and rm roots array, and two
  copied the git init, config, add and commit sequence that initRepository
  already provides. The factory also resolves real paths, so the path
  comparisons in the tests get stricter rather than looser.
  
  * test(sisyphus): add a makeRelease helper for the orchestrator, package and stone
  
  Twenty-two orchestrator tests started with the same three lines building an
  orchestrator, the fixture package and the pending stone, which
  commitPlannedRelease then consumes. One helper returns the triple.
  
  * test(sisyphus): add a patchJson helper for manifest and config edits
  
  Fourteen release tests read a JSON file, spread it into a new object with one
  or two changed keys and wrote it back. patchJson does that in one call. The
  four compact writes now use the pretty layout, which no test asserts on, and
  the one site that needs the current scripts keeps its explicit read.
  
  * test(sisyphus): table the preflight refusal and repository restore checks
  
  The invalid build output refusal joins the preflight table, which also
  checks the ledger, tags and commit marker. Two dist-tag tests with one
  input become one, and the repeated restore assertions move into a helper.
  
  * test(sisyphus): pin the unsupported Bitbucket provider outcome
  
  createGitProvider is the public boundary that reports a Bitbucket remote
  as unsupported, but nothing asserted its message, hint or exit code. Pin
  them so the stub class behind it can be replaced safely.
  
  * refactor(sisyphus): drop the Bitbucket provider stub and the unused deleteRelease
  
  Every BitbucketProvider method threw the same Exit, and createGitProvider
  called ensureAvailable straight after construction, so only that one
  error was ever observable. Throw it from createProvider instead; message,
  hint and exit code are unchanged and now pinned by a test.
  
  deleteRelease had no caller, and its two swallowing catch blocks went
  with it.
  
  * refactor(sisyphus): compare release versions with Bun.semver.order
  
  The hand-written SemVer precedence comparator was used once, to refuse a
  bump that does not move the version forward. Bun.semver.order implements
  the same precedence, so delete the comparator and its test, which only
  restated the SemVer rules. The bump regression tests still pin the
  refused backwards prerelease tag.
  
  Checked against the old comparator on 350,000 random version pairs and
  on 200,000 random bump, tag and graduation calls through the whole of
  VersionCalculator.bump: no difference in result, message or hint.
  
  * refactor(sisyphus): replace the CI generator classes with one function
  
  An abstract class, two subclasses and a factory served two providers and
  one caller. generateWorkflows now reads the templates and returns the
  files to write, and the files it returns already say which of them exist,
  so the separate existing-file lookup goes. The next steps become a table
  keyed by provider.
  
  An unsupported provider still fails with the same plain error before
  anything is logged. Checked against the old CLI on 27 runs across GitHub,
  GitLab and Bitbucket remotes: identical stdout, stderr, exit codes and
  written files.
  
  * refactor(sisyphus): remove unused StoneManager surface
  
  listReleasedTimestamps had no caller. deleteMany had one, and its count
  and delete's boolean result were never read, so delete now removes the
  file if it exists and returns nothing, and stone merge loops over delete
  the way roll already does.
  
  * refactor(sisyphus): derive bump precedence from BUMP_ORDER
  
  BUMP_PRIORITY restated the order BUMP_ORDER already carries, so higherBump
  now compares positions in BUMP_ORDER and ties still keep the first bump.
  The BUMP_ORDER test only copied the constant back to itself; the
  higherBump table now pins the order through behaviour.
  
  * refactor(sisyphus): use the provider pull request type in the analyser
  
  PullRequestInfo copied PullRequest and renamed headBranch to branch, so
  every fetch mapped the provider result into a near-identical object. Pass
  the provider result through and read headBranch directly.
  
  * test(sisyphus): restore the working directory once in the test preload
  
  Twenty-odd tests each saved the starting directory and chdir'd back in
  their own afterEach, and a new test that forgot would leave every later
  file in a deleted directory. The root preload now restores it after every
  test, so the copies in the six files outside the release tests go.
  
  The roll, release and ledger test files keep their own copies for now;
  they are owned by the release-path work and the preload makes them
  redundant rather than wrong.
  
  * test(sisyphus): use tempDirectoryFactory for per-file fixture roots
  
  Six service tests kept their own roots array, mkdtempSync calls and a
  cleanup afterEach. The shared factory from @r5n/cli-core/testing does the
  same, already serves hydra and atlas, and returns the resolved path.
  Fixtures built by createWorkspaceFixture and the release and ledger tests
  are left alone.
  
  * test(sisyphus): table the two optional-description tests of version
  
  The trimming test and the whitespace-only test differed only in the
  description and message positionals and in the expected description. Both
  cases and their names are kept as rows; dropping the trim or the empty
  check still fails the matching row. The three CommitAnalyzer release-commit
  tests were not tabled: the table came out two lines longer.
  
  * refactor(sisyphus): drop local copies of core error helpers and dead fallbacks
  
  Several modules re-implemented errorMessage and hasErrorCode with casts
  to NodeJS.ErrnoException and a private isFileSystemError; they now use
  the helpers from @r5n/cli-core.
  
  ConfigManager merges the defaults and the strict schema rejects a config
  missing ignore, commit, release, changelog or dependents, so the
  nullish fallbacks on those keys could never run. Stone show now walks
  BUMP_ORDER instead of repeating the five bumps, and actions init builds
  the list of all workflows once.
  
  * refactor(sisyphus): share the abort and resume flag conflict list
  
  validateModeFlags spelled the same eleven flags out twice, with
  --resume as the only extra entry for --abort. One list now serves both
  modes, keeping --resume between --push and --tags so the error message
  reads as before.
  
  Checked against the old function over every combination of the roll
  flags (186,624 argument sets): identical errors, hints and exit codes.
  
  * test(sisyphus): move the roll option error test into the CLI contract suite
  
  The file held one test and a hand-rolled temp directory fixture. The
  contract suite already spawns the CLI in a fixture and asserts the JSON
  error shape, so the test lives there unchanged in what it asserts: a
  misspelled option is a JSON usage error with exit code 2 and creates
  nothing. Making roll non-strict still fails it.
  
  * refactor(sisyphus): replace the commit type to bump table with the rule it encodes
  
  Every entry of COMMIT_TYPE_TO_BUMP was patch except feat, and the lookup
  fell back to patch, so the table was the rule 'feat is minor, anything
  else is patch' that PullRequestAnalyzer already wrote as an expression.
  FEATURE_COMMIT_TYPE now lives in constants and both analysers use it.
  
  Checked against the old CLI by analysing commits of 23 subjects, including
  breaking, unknown and prototype-named types: identical stones and output.
  
  * refactor(sisyphus): key migrated stones straight from the Stone
  
  stoneKey already accepts anything with a message, a description and the
  three bump lists, which is exactly what a Stone exposes, so
  isAlreadyMigrated no longer rebuilds an object field by field.
  
  * refactor(sisyphus): drop runtime re-checks of typed ledger transitions
  
  setPhase and transitionOperation re-validated arguments whose types
  already forbid anything else, and every caller passes a literal. An
  unknown value still fails closed in the ordering and transition checks
  that follow.
  
  * refactor(sisyphus): remove the unreachable workspace mode of toStoneData
  
  migrate is the only production caller and passes no context, so the
  unknown-package refusal and the dependent collection ran only in the two
  tests written for them.
  </details>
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

</details>

### 🪨 Documentation
**Packages:** `@r5n/cli-core` · `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`43ee4bb`](https://github.com/r5n-labs/clis/commit/43ee4bb) docs: remove stray release entries from the changelogs (#143)
  <details>
  <summary>Details</summary>

  The squash body of #135 carried eleven empty "release" commit subjects that
  a test run had created by accident, and the 2026-12-03 release copied them
  into the root, core and sisyphus changelogs.
  </details>

</details>

### 🪨 Tests
**Packages:** `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

- [`0db36c6`](https://github.com/r5n-labs/clis/commit/0db36c6) test(tools): stop tests from reaching network git remotes (#137)
  <details>
  <summary>Details</summary>

  A release test that loses its working directory runs git, including a
  push, in the real repository. The preload now lets git use local paths
  only, and the two fixtures with a stand-in ssh open that transport in
  their own repository.
  </details>

</details>

## 2026-12-03 - @r5n/argus@0.6.3, @r5n/ariadne@0.6.1, @r5n/atlas@0.7.4, @r5n/cli-core@0.7.4, @r5n/hydra@1.1.4, @r5n/sisyphus@0.15.3, @r5n/tools@0.5.3

**Packages**
- 🐛 `@r5n/argus` 0.6.2 → 0.6.3
- 🐛 `@r5n/ariadne` 0.6.0 → 0.6.1
- 📦 `@r5n/atlas` 0.7.3 → 0.7.4
- 🐛 `@r5n/cli-core` 0.7.3 → 0.7.4
- 🐛 `@r5n/hydra` 1.1.3 → 1.1.4
- 🐛 `@r5n/sisyphus` 0.15.2 → 0.15.3
- 🐛 `@r5n/tools` 0.5.2 → 0.5.3

### 🪨 Refactoring
**Packages:** `@r5n/cli-core` · `@r5n/sisyphus` · `@r5n/argus` · `@r5n/ariadne` · `@r5n/hydra` · `@r5n/tools`

<details>
<summary>Commits (4)</summary>

- [`f28e3f3`](https://github.com/r5n-labs/clis/commit/f28e3f3) refactor(core): export the failure exit code and add attempt helpers (#135)
  <details>
  <summary>Details</summary>

  * refactor(core): export the failure exit code and add attempt helpers
  
  Packages redeclare the same exit-code constant in many modules and repeat
  the same try/catch that turns a throw into undefined. Exporting the
  constant core already owns, and adding attempt and attemptAsync for the
  lookup that only means "absent", lets each package delete its copies.
  
  * test(sisyphus): pin the ledger path validation messages
  
  The regular-file, package-manifest and repository-root failure messages had no
  test, so folding the lstat blocks and the git path lookups into shared helpers
  could have changed them unnoticed. Pin each message against the current code
  first.
  
  * refactor(sisyphus): share the ledger path checks and git path lookups
  
  assertDirectory, assertRegularFile and the two inline lstat blocks differed only
  in the expected kind and the message subject, and the repository root and git
  path lookups were the same eleven lines twice. One assertPathKind and one
  readGitPath now produce the same messages. The isSymbolicLink half of each check
  was redundant because lstat never follows a link.
  
  * test(sisyphus): pin the registry URL rejection reasons
  
  Only the credential-free message was covered. The absolute-URL message and the
  protocol check had no test, and both are about to move behind a shared parser.
  
  * refactor(sisyphus): parse credential-free registry URLs in one place
  
  The ledger and the npm registry resolver each re-implemented the same five-way
  check (HTTP or HTTPS, no credentials, query or fragment). They now share
  credentialFreeHttpUrl, so the two cannot drift. Both error messages are
  unchanged.
  
  * test(sisyphus): pin the dist-tag channel edge cases
  
  A canonical tag.N prerelease keeps its snapshot suffix, while a numeric or
  timestamp-only first identifier is rejected. Both are about to share a channel
  parser with the package artifact script, so pin the current outcomes first.
  
  * refactor(sisyphus): derive the npm dist-tag channel with the shared helper
  
  prereleaseChannel and its snapshot-suffix regex duplicated
  inferNpmPrereleaseTag from the package artifact script. The canonical tag.N
  form still wins first, so its suffix handling is unchanged, and the inputs the
  two helpers treat differently are all rejected as invalid dist-tags with the
  same error.
  
  * refactor(sisyphus): drop the oldVersion alias from the ledger package input
  
  The only production caller passes version, so the alias and its mismatch check
  guarded a case the type no longer allows. The stored oldVersion field is
  untouched, so persisted ledgers and --json output are unchanged.
  
  * refactor(sisyphus): reuse the release helpers that already exist
  
  abort re-implemented the repository root lookup, publishToNpm repeated the
  prepared-key guard that prepareNpmArtifacts already starts with, the tag
  reconciliation hand-rolled resolveRef, push-reconcile inlined hasCommit and
  release-notes kept a one-line wrapper over Stone.affectsPackage. Each now calls
  the existing helper, and the unused exports in release-notes are dropped.
  Abort now rejects an empty git root like the rest of the release path, which
  git rev-parse --show-toplevel never produces on success.
  </details>
- [`eff6195`](https://github.com/r5n-labs/clis/commit/eff6195) refactor(core): write files atomically through one helper (#132)
  <details>
  <summary>Details</summary>

  * refactor(core): add writeFileAtomically
  
  Four packages carry seventeen copies of the write-a-temporary-file-then-rename
  routine, with small differences in the temporary name, the mode handling and the
  cleanup. One shared helper fixes the contract: an exclusively created hidden
  temporary file in the target's directory, a mode that the umask cannot narrow,
  optional fsync of the file and the directory, and removal of the temporary file
  on every failure with the original error rethrown.
  
  * refactor(core): write the config file through writeFileAtomically
  
  ConfigManager carried its own temporary-file-and-rename routine. It now passes
  the content and the existing file's mode to the shared helper; the temporary
  file is hidden and carries the process id, and a failed save still removes it.
  
  * refactor(hydra): write records through writeFileAtomically
  
  Ten stores each staged a '<path>.<pid>.tmp' file and renamed it over the record,
  with their own flags, cleanup and, in two of them, fsync. They now call the
  shared helper. The lease file and the pf anchor files keep their fsync through
  'durable'; the pf files gain the directory fsync the lease file already had, and
  the scale set, guard and tart slot writers now remove their temporary file when
  a write fails.
  
  * refactor(core): keep the temporary file name independent of the target's
  
  The temporary name embedded the target's base name, so a target whose name is at
  the 255-byte file-name limit could not be written: the existing ariadne store
  test that writes such a record failed with ENAMETOOLONG. The name is now
  '.<pid>.<uuid>.tmp', which also fits every target the previous per-package
  names could write.
  
  * refactor(ariadne): write records through writeFileAtomically
  
  The store's writeAtomically, the trust record, the knowledge rewrite and the
  hook settings writer each staged and renamed a temporary file themselves. They
  now call the shared helper and keep only what is theirs: the directory is
  created first, and the settings writer still canonicalises the path and
  passes the existing file's mode. The link-based writeExclusively and
  publishExclusively stay, because a new contract must never replace a file.
  
  * refactor(core): let writeFileAtomically stream through a writer
  
  Argus writes run reports and snapshot indexes as compact JSON in 1 MiB chunks
  so that a large report never exists as one string, and a test pins that.
  Content may now be a function that writes to the open descriptor, which keeps
  the temporary-file lifecycle in one place without forcing the document into
  memory.
  
  * refactor(argus): write the cache and the config through writeFileAtomically
  
  writeJson and ConfigEditor each staged a temporary file and renamed it. The
  compact layout keeps streaming: writeCompactJson now takes the descriptor that
  the helper opens, so it no longer opens and closes the file itself.
  </details>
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
- [`999f821`](https://github.com/r5n-labs/clis/commit/999f821) refactor(ariadne): drop the copied MCP tool name list (#130)
  <details>
  <summary>Details</summary>

  tool-names.ts kept a hand-written third copy of the 15 MCP tool names next
  to the tool table in tools.ts, which is the real source of the names, and
  the pinned list in the tool-set test. Only tests imported it, so it
  guarded nothing at run time and every tool change had to be made in three
  places.
  
  The pinned list now lives once, in the shared MCP test helpers, and both
  the server test and the tool-set test compare the live tool listing with
  it. The skills drift test takes its tool names from the tool table itself,
  so a renamed tool is also caught when a skill still names the old one.
  
  HUMAN_ONLY_OPERATIONS had no production caller either; its only consumer is
  the tool-set test, so it moves into that test and the file is deleted.
  Nothing the installed skills or the managed AGENTS.md block print has
  changed, so ari doctor reports no install as out of date. The package guide
  now names the tool table as the source and the tests as the pin.
  </details>

</details>

## 2026-12-03 - @r5n/argus@0.6.2, @r5n/ariadne@0.6.0, @r5n/atlas@0.7.3, @r5n/cli-core@0.7.3, @r5n/hydra@1.1.3, @r5n/sisyphus@0.15.2, @r5n/tools@0.5.2

**Packages**
- 🐛 `@r5n/argus` 0.6.1 → 0.6.2
- ✨ `@r5n/ariadne` 0.5.1 → 0.6.0
- 🐛 `@r5n/atlas` 0.7.2 → 0.7.3
- 🐛 `@r5n/cli-core` 0.7.2 → 0.7.3
- 🐛 `@r5n/hydra` 1.1.2 → 1.1.3
- 🐛 `@r5n/sisyphus` 0.15.1 → 0.15.2
- 🐛 `@r5n/tools` 0.5.1 → 0.5.2

### 🪨 Features
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`2af46ca`](https://github.com/r5n-labs/clis/commit/2af46ca) feat(ariadne): tell agents to remove their worktree and branch when the work is finished (#129)
  <details>
  <summary>Details</summary>

  Agents that work in a worktree of their own leave it and its branch behind
  when the task is over, and after a squash merge `git branch -d` no longer
  removes the local branch, so the clutter stays until a person clears it.
  
  The managed AGENTS.md block now says that an agent removes the worktree and
  the branch it created, local branches included, and never one it did not
  create, one with uncommitted changes or one that a process still uses.
  
  A repository with the block installed is reported as out of date by
  `ari doctor` and `ari install --check` until `ari install` rewrites it.
  </details>

</details>

### 🪨 Refactoring
**Packages:** `@r5n/atlas` · `@r5n/tools` · `@r5n/ariadne` · `@r5n/argus` · `@r5n/sisyphus` · `@r5n/hydra` · `@r5n/cli-core`

<details>
<summary>Commits (7)</summary>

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
- [`935d4ca`](https://github.com/r5n-labs/clis/commit/935d4ca) refactor(ariadne): remove duplicated test fixtures and dead code (#127)
  <details>
  <summary>Details</summary>

  * refactor(ariadne): drop dead store code and own-use exports
  
  initialiseStore had no production caller left: 'ari init' writes the
  configuration through initialiseConfig, so only the test repository
  helper used it. The helper now writes the default configuration itself.
  
  AriadneContext and SnapshotKind were never referenced, and 35 value
  exports were only read inside their own module. Making them private
  narrows each module's surface to what other modules actually use.
  
  * refactor(ariadne): read error codes and messages through cli-core
  
  record-lock kept a private errorCode cast, install and uninstall each
  kept a messageOf copy, and six more sites cast errors to
  NodeJS.ErrnoException to read the code. cli-core now exports
  errorCode and errorMessage with the same results for every error these
  sites see, so the copies go and the casts stop claiming a type the
  value may not have. A thrown null or undefined is now rethrown as is
  instead of failing with a TypeError on the property read.
  
  * test(ariadne): spawn the CLI and git through the shared runProcess
  
  The ari and runGit helpers each spelled out Bun.spawn with piped output
  and the same three-way Promise.all. cli-core's testing subpath now
  provides runProcess with the same stdin, env and capture behaviour.
  runGit keeps its own environment (a per-repository global config with
  an excludes file), so core's git helper, which points the global config
  at /dev/null, is not a drop-in replacement and is not used here.
  
  * test(ariadne): share one review-argus fixture between the review tests
  
  The verdicts test was created by copying the review-argus set-up: the
  reviewed pack, the argus config and fake, and the environment, review,
  trust, prompt and section helpers. review.test.ts carried a third copy
  of changedTask and the heredoc answer. They now come from
  tests/helpers/review.ts. Every test stays in its file, and each file
  keeps its own leads(), whose filter differs.
  
  * test(ariadne): move the install tests onto the shared installation helper
  
  tests/helpers/installation.ts arrived after install.test.ts and
  install-interactive.test.ts, which kept their own fake agents, git
  symlink and PATH list, while install-check and install-summary each
  carried another copy of install and installJson. The helper now also
  offers the install pair and the common SETUP flags. No test reads the
  fake agents' version strings, so the helper's versions serve all files.
  
  * test(ariadne): share the process, polling and tree-hash helpers
  
  interrupt, doctor and runner each defined alive() and a polling loop,
  four files spawned ari in the background by hand, the bugfix probe
  contract was spelled out three times, and the snapshot tests hashed
  directories with a copy of memory's snapshotTree. They now use
  tests/helpers/process.ts, spawnAri, regressionProbe, snapshotTree and
  cli-core's until. The polls keep their timeouts, now fail with a named
  wait, and the concurrency wait is bounded instead of spinning until the
  test timeout.
  
  * test(ariadne): seed and commit fixture repositories in one call
  
  Thirty-five test files opened their beforeEach with the same steps:
  create a repository, write one or a few files, commit them as "base".
  seededRepo does those steps, so each prelude says only which files the
  repository starts with. The per-file beforeEach and afterEach hooks stay
  where they were.
  
  * test(ariadne): keep the design section names and filled design in one helper
  
  Each design flow test copied the seven section names and the builder of
  a filled design from the one before it, and the pack test listed the
  names again. tests/helpers/design.ts now holds the literal list, the
  feature criteria and designText. The list stays a test literal rather
  than the source's DESIGN_SECTIONS, so the tests that count sections
  still compare against an independent expectation.
  
  * test(ariadne): drive the interactive install through the shared inTerminal
  
  install-interactive.test.ts kept a 58-line copy of the terminal harness
  from before tests/helpers/terminal.ts existed. inTerminal now also
  answers select, multiselect and text prompts, accepts string and list
  answers, and returns the initial value for "<initial>"; for a confirm
  prompt it records the same shown entry as before, as the trust test
  asserts. The copy also recorded each prompt's options, which no test
  read, so that is not carried over.
  
  * test(ariadne): assert the built-in pack order once
  
  "implement the design's pack table in order" listed the eight pack
  names, and the resolvePack tests for availablePacks and the
  unknown-pack hint list them again in the same order. Reversing
  BUILTIN_PACKS fails both resolvePack tests (and the gatesHash tests that
  take the first pack), so the extra list adds no detection. The table
  test keeps the pack contents check.
  
  * test(ariadne): fold the first MCP task-loop test into the design flow
  
  server.test.ts walked ari_new, ari_ready, ari_next, ari_start,
  ari_check, ari_note, ari_done and ari_list with literal expectations,
  and design-flow.test.ts runs every one of those tools against the CLI's
  full document through sameAsCli. Only ari_knowledge_search had no other
  test, so the design flow now searches for its decision through
  sameAsCli and expects one match. Making the tool return no matches fails
  the design flow, and so does making the shared search document return
  none (which sameAsCli alone would not notice), so the server test can
  go. The ari_block and ari_context test stays.
  </details>
- [`bc53952`](https://github.com/r5n-labs/clis/commit/bc53952) refactor(argus): remove duplicated test scaffolding and copied code (#125)
  <details>
  <summary>Details</summary>

  * refactor(argus): drop dead ArgusContext and exports used only in their own file
  
  ArgusContext had no user. MAX_RETRY_AFTER_MS, ReportIndex and thirty
  types and constants were exported although nothing outside their own
  module needs them, which widened each module's surface for no caller.
  
  The Retry-After bound test built both its header and its expected wait
  from the exported cap, so changing the cap moved the test with it. It
  now states the five-minute cap as literals, which pins it. The two
  tests that named ReportIndex use ReturnType<typeof reportIndex>, the
  same type the alias held.
  
  * refactor(argus): validate verdicts and config keys in one place each
  
  The verdict lookup with its "Unknown verification verdict" failure was
  written three times, and the array and duplicate review ID check twice,
  because the v2 submission and the snapshot index copied the v1 import.
  They now share verdictValue and uniqueVerdicts, with the same messages.
  
  The closed config schema listed the eight settings that
  "argus config set" may write a second time, so a new setting could be
  added to one list and not the other. The schema now spreads SETTINGS,
  which moves beside it into validation.ts.
  
  * refactor(argus): read errno codes through the core helpers
  
  EvaluationStore kept a private errorCode, and project-files and
  ReviewSnapshotStore tested "code" in error inline. Every site compares
  the code of a Node.js system error with a string literal, so core's
  errorCode and hasErrorCode give the same answer and the private copy
  can go.
  
  * test(argus): build git fixtures on the shared core helpers
  
  Nine test files each carried their own git runner and commit sequence,
  and they disagreed about isolation: two ignored the user's global and
  system configuration, three only the system one, and four neither. They
  now use initRepository and gitSync from @r5n/cli-core/testing, so every
  fixture repository is isolated the same way.
  
  The variants that matter stay explicit at their call sites: forced adds
  in project-selection, an empty commit without adding files in
  run-interactive, and a repository rooted above the project in cli.test.
  gitInput in helpers.ts covers the two calls that feed git through
  stdin.
  
  * test(argus): collect subprocess output through one helper
  
  cli(), the init hand-off runner and the two benchmark runners each
  spawned a process and collected stdout, stderr and the exit code by
  hand, and the benchmark copies repeated the credential scrub that cli()
  already applied. runCommand wraps core's runProcess with that scrub, and
  cli() is now a call to it, so every spawned command starts without
  provider credentials.
  
  * test(argus): answer a whole plan through fixture().evaluate
  
  Eleven tests built a ReviewRunner with the stock answer and a fresh
  RequestBatcher only to fill the cache before asserting on the next plan.
  fixture().evaluate(plan?) does that once and returns the plan it
  answered, so those tests state what they need instead of the runner
  wiring. Tests where the evaluator itself is under test keep building
  the runner directly.
  
  * test(argus): choose the stock answer through response(payload, choice)
  
  Three files carried the same insufficient() that rewrote the stock
  answer to "insufficient_context", and handoff and the benchmark test
  rewrote it to "misleading" or the expected label inline. response() now
  takes the choice and fixture().evaluate() passes it through, so one
  factory builds every answer.
  
  run-pipeline's default evaluator now wraps response() instead of
  passing it by reference, because the evaluator also receives the
  request index, which would otherwise arrive as the choice.
  </details>
- [`84a0d5c`](https://github.com/r5n-labs/clis/commit/84a0d5c) refactor(sisyphus): remove duplicated test scaffolding and dead code (#124)
  <details>
  <summary>Details</summary>

  * refactor(sisyphus): remove dead code and module-private exports
  
  UNKNOWN_HASH and the SisyphusContext type had no reference anywhere in
  the repository. Ten other values were exported but only used inside
  their own module, so their export keyword only widened the module
  surface and produced false unused-export reports.
  
  * test(sisyphus): spawn the CLI and git through the core test helpers
  
  Twenty test files each carried their own copy of the Bun.spawn and
  Promise.all capture block, eleven defined the CLI path, four spelled out
  the isolated Git environment and six had a private git or runGit helper.
  They now use runProcess, git, initRepository and isolatedGitEnv from
  @r5n/cli-core/testing and a small tests/helpers/cli.ts with CLI_PATH and
  runSis. The spawned commands, their working directories, environments
  and stdin are unchanged; fixture repositories are now created with the
  global Git configuration isolated, as the repository guide requires.
  
  * test(sisyphus): read release fixtures through the core git helper
  
  helpers/release-orchestrator.ts exported gitText and roll.test.ts kept a
  byte-identical private copy; both trimmed stdout exactly as the core
  git helper does, and no test asserts their error text. The 220 call
  sites now use git from @r5n/cli-core/testing, which also isolates the
  global Git configuration of the inspecting commands.
  
  * test(sisyphus): share release ledger and provider release seeds
  
  Nineteen tests spelled out all eight ledger options to change one or
  two of them; createTestLedger supplies the defaults in the same key
  order and keeps publishOnly explicit at every call site because it
  changes ledger validation. The two provider resume files copied the same
  pushed-release seed and PROVIDER_RELEASE constant, which now live in
  helpers/github-remote.ts with the pushed refs as an argument. Nine tests
  repeated the identical preflight-to-commit prologue, now
  commitPlannedRelease; tests whose subject is the call order keep their
  explicit steps.
  
  * test(sisyphus): share the npm publication prologue
  
  Twelve npm publication tests opened the same fixture, registry and
  public package, and eleven built the orchestrator and ran the external
  release initialisation and finalisation in the same three lines. Two
  local helpers now hold those steps. The commits, manifest snapshots and
  the two tests whose subject is preparing an artefact before the source
  changes keep their explicit steps, as do the root build tests that build
  the orchestrator before committing its configuration.
  
  * test(sisyphus): let one factory own the release fixture lifecycle
  
  Fifteen describe blocks in fourteen files repeated the same afterEach:
  return to the original directory, then remove the fixture repository
  and its bare remote. releaseFixtureFactory registers that cleanup once
  per describe block, still changing directory before it removes
  anything, and hands out fixtures it tracks itself. Blocks that also run
  a registry keep their own afterEach for it, registered first so the
  registry still stops before the fixture is removed.
  
  * test(sisyphus): table-drive the amended release commit recovery cases
  
  The unrelated-change and owned-metadata amendments ran the same release,
  recovery and assertions and differed only in the file they amended. One
  test.each keeps both cases, their names and every assertion. The GitHub
  remote pair and the packed-artefact pair assert different things per
  case, so they stay separate tests.
  
  * refactor(sisyphus): use the core error helpers in the release ledger
  
  errorDetail had the same body as errorMessage from @r5n/cli-core, and
  isErrorCode accepted any object whose code equals the given string,
  which is what hasErrorCode does. The ledger now uses the shared helpers,
  so its messages and error-code checks are unchanged. ReleaseSource keeps
  isFileSystemError because it also requires an Error instance.
  </details>
- [`86bbb44`](https://github.com/r5n-labs/clis/commit/86bbb44) refactor(hydra): remove duplicated test scaffolding and local helpers (#123)
  <details>
  <summary>Details</summary>

  * chore(hydra): remove the unused selectProfile picker
  
  Its last callers went away when the CLIs moved to cli-core v1, so the
  interactive profile picker and its select import were dead code.
  
  * refactor(hydra): stop exporting names only their own module uses
  
  accepts, the socketPath function, POLL_INTERVAL_MS and the Account,
  InitResult and Migration types are used only inside the file that
  declares them; no module or test imports them, so the exports only
  widened the package's internal surface.
  
  * refactor(hydra): use cli-core errorMessage instead of local copies
  
  Nine modules each declared a private message, reason or errorText
  helper with the same body as cli-core's errorMessage. Using the shared
  helper leaves one definition of how an unknown failure becomes text.
  
  * refactor(hydra): keep one list of the non-routable IPv4 blocks
  
  The softnet block list, the pf hydra_block4 table and the public
  address check each spelled out the same eleven blocks, and the
  reference documents the first two as the same list. One exported
  NON_ROUTABLE_BLOCKS in net/ipv4 removes the risk that they drift; the
  public check adds the three documentation ranges to it. The rendered
  order is unchanged.
  
  * test(hydra): spawn the CLI through one runHydra helper
  
  About twenty suites each declared CLI_PATH and copied the same
  spawn-and-collect block, differing only in the environment and in which
  fields they returned. tests/helpers/cli.ts now exports CLI_PATH and
  runHydra, built on cli-core's runProcess; each suite keeps its own cwd,
  HOME and environment. The plutil and sh helpers use runProcess directly.
  
  * test(hydra): wait with cli-core until instead of eight local copies
  
  Eight suites carried the same poll-until-deadline loop with their own
  WAIT_MS and STEP_MS. cli-core's until has the same message and a 5 s
  budget; the three suites that used 3 s only fail later when a wait
  never ends.
  
  * test(hydra): share the Linux pool and serve fixtures
  
  The serve, serve-slots and guard-watch suites copied the same supervisor
  timing, Linux PoolConfig and slot spec (differing only in runner group
  and image), and host-budget and pools-config copied the same JSON Linux
  pool. tests/helpers/pools.ts holds one of each, with the runner group
  and image as parameters.
  
  * test(hydra): share the fake tools' state file and lock
  
  The fake container and tart tools had the same load, atomic save and
  directory lock, differing only in the state type, because the tart fake
  began as a copy of the container fake. tests/helpers/fake-state.ts now
  holds them; both fakes still re-run themselves from the same directory,
  so the child processes resolve the import.
  
  * test(hydra): table the GitHub URL parsing cases
  
  The seventeen one-sentence tests become one table of accepted URLs and
  one of refused URLs. Every URL keeps its own row, including those that
  shared a test, and the two describeGitHubTarget cases become a column
  of the accepted table.
  
  * test(hydra): create host fixture directories with tempDirectoryFactory
  
  Fifteen suites tracked their temporary roots in a roots array and
  removed them through the local tempRoot and removeRoots helpers, which
  did what cli-core's tempDirectoryFactory does (real path, removal after
  each test). The suites now use the factory and the local helpers are
  gone. Where a suite's afterEach stops daemons, supervisors or fakes, the
  factory is created after that hook so the directories are still removed
  only once those have stopped.
  
  * test(hydra): use tempDirectoryFactory for per-test temporary roots
  
  Twenty-two suites kept a roots array, pushed each mkdtemp result into it
  and removed them in afterEach, or made and removed one directory in
  beforeEach and afterEach. They now take their directories from
  cli-core's tempDirectoryFactory, created after any afterEach that stops
  servers or fakes so the removal still runs last.
  
  job-hooks and legacy-fleet keep their own directories: they test path
  canonicalisation and runner process matching, which a real-path root
  would no longer exercise on macOS.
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

</details>

### 🪨 CI
**Packages:** `@r5n/tools` · `@r5n/sisyphus`

<details>
<summary>Commits (2)</summary>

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

</details>

## 2026-12-03 - @r5n/argus@0.6.1, @r5n/ariadne@0.5.1, @r5n/atlas@0.7.2, @r5n/cli-core@0.7.2, @r5n/hydra@1.1.2, @r5n/sisyphus@0.15.1, @r5n/tools@0.5.1

**Packages**
- 📦 `@r5n/argus` 0.6.0 → 0.6.1
- 🐛 `@r5n/ariadne` 0.5.0 → 0.5.1
- 📦 `@r5n/atlas` 0.7.1 → 0.7.2
- 📦 `@r5n/cli-core` 0.7.1 → 0.7.2
- 🐛 `@r5n/hydra` 1.1.1 → 1.1.2
- 🐛 `@r5n/sisyphus` 0.15.0 → 0.15.1
- 🐛 `@r5n/tools` 0.5.0 → 0.5.1

### 🪨 Bug fixes
**Packages:** `@r5n/hydra` · `@r5n/tools` · `@r5n/sisyphus`

<details>
<summary>Commits (2)</summary>

- [`833506c`](https://github.com/r5n-labs/clis/commit/833506c) fix(hydra): declare the repository that npm provenance checks (#115)
  <details>
  <summary>Details</summary>

  Hydra was the only published package whose manifest had no repository field.
  npm compares that field with the source repository of a provenance statement,
  so enabling provenance would have failed the hydra publish while the other
  four passed.
  
  A test now requires every published package to name this repository.
  </details>
- [`3981101`](https://github.com/r5n-labs/clis/commit/3981101) fix(sisyphus): keep the generated release ledger as an artifact on github.com (#112)
  <details>
  <summary>Details</summary>

  The pull request release workflow that "actions init --release" generates
  starts from a pull_request closed run, and GitHub gives such a run a
  read-only cache scope. Its "Save release state" step was denied, so a
  publish that failed halfway left no ledger for roll --resume and the
  documented recovery, Re-run failed jobs, started from nothing.
  
  On github.com the generated workflow now uploads the ledger as the
  sisyphus-release-state artifact of the run, including hidden files because
  the ledger lives under .git, and replaces it on every attempt. Attempts
  after the first list the artifacts of the same run and download the one
  that they find; if the listing fails the job stops instead of resuming from
  nothing. The job gains actions: read for this.
  
  Other hosts keep the cache. upload-artifact and download-artifact v4 and
  later do not support GitHub Enterprise Server, which the template
  supports, so the artifact steps run only when github.server_url is
  https://github.com and the cache steps only elsewhere.
  
  The tests cover both paths of the template, the host conditions and the
  find step against a stubbed gh, and the documentation says which host uses
  which.
  </details>

</details>

### 🪨 Tests
**Packages:** `@r5n/ariadne`

<details>
<summary>Commits (1)</summary>

- [`9bf1b43`](https://github.com/r5n-labs/clis/commit/9bf1b43) test(ariadne): stop the git that an interrupted run leaves behind before ageing its index (#110)
  <details>
  <summary>Details</summary>

  The test that ages the temporary index of a killed "ari done" only killed
  ari itself. The git that ari had started, still running a clean filter,
  carried on once the test removed the filter's marker file, and wrote the
  index into the directory. That bumped the directory's modification time
  after the test had set it two hours back, so doctor saw a fresh directory
  and reported "ok" instead of the expected warning.
  
  The window is narrow, which is why it failed on some runs only: in CI it
  broke the release run and a pull request run, and a copy of the test with a
  filter that finishes 0.8 to 0.9 seconds late fails five times in nine. The
  test now starts "ari done" in its own process group, kills the whole group
  and waits for the filter's shell to be gone before it ages anything, as the
  base worktree test next to it already does for its check. The same
  late filter passes fifteen times in fifteen.
  </details>

</details>

### 🪨 CI
**Packages:** `@r5n/tools` · `@r5n/sisyphus`

<details>
<summary>Commits (3)</summary>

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

</details>

## 2026-12-02 - @r5n/argus@0.6.0, @r5n/ariadne@0.5.0

**Packages**
- ✨ `@r5n/argus` 0.5.0 → 0.6.0
- ✨ `@r5n/ariadne` 0.4.0 → 0.5.0

### 🪨 Features
**Packages:** `@r5n/ariadne` · `@r5n/argus`

<details>
<summary>Commits (5)</summary>

- [`dbda31b`](https://github.com/r5n-labs/clis/commit/dbda31b) feat(ariadne): install six on-demand skills (#106)
  <details>
  <summary>Details</summary>

  * feat(ariadne): install six skills, each in its own directory
  
  One skill could not carry the whole workflow: the loop, designing a
  feature, writing a contract, implementing, reviewing and memory each
  need their own trigger and their own short text. Agents load a skill on
  demand from its description, so six small skills cost less context than
  one long one and fire at the right moment.
  
  The registry lists the skills in a fixed order and `ari skills install`
  writes `<dir>/<name>/SKILL.md` for each, with a receipt per file, so a
  second run is byte-identical, an edited managed copy is restored and
  uninstall gives the original bytes back. A SKILL.md that ari did not
  write is refused for that skill only: the others are still written, the
  entry says `refused` with its reason, and the exit code is 1.
  
  `ari skills install` and `uninstall` take `--skill <names>`, and
  `ari skills list` shows every skill with whether each agent has it
  installed and current. The install planner keeps one target per agent
  and scope and aggregates the six, so the wizard row says how many, and
  `ari doctor` names each missing or outdated skill together with the
  command that fixes it. An installation with only the old `ariadne` skill
  gets the other five, and `ariadne` refreshed, on the next install.
  
  Behaviour change: `ari skills install --json` now prints an array with
  one entry per agent and skill, each keeping the earlier entry shape. The
  `file` of a `skill` row in `ari install` and `ari uninstall` is now the
  skills directory. The managed AGENTS.md block gains two lines about
  designing first and where the skills live.
  
  * test(ariadne): guard the skills against drift and walk their sequence
  
  A skill that names a command, flag, MCP tool, pack, gate or note kind
  that no longer exists teaches an agent to fail, and nothing else would
  notice. The drift guard parses every skill and the managed AGENTS.md
  block against `ari --help --json`, the shared MCP tool list, the
  built-in packs, the gate kinds and the knowledge kinds. Its negative
  controls pin what it reports, so the guard cannot go quiet unnoticed. It
  also pins the size limits, the "Use when" description, the front matter
  and that each skill ends with what only people do.
  
  The scenario test follows the sequence the skills prescribe through the
  public CLI in a temporary repository, with a scripted person for
  `ari approve` and a fake review agent: contract, ready, start, design,
  a failing then passing check, a snapshot, approval, a decision note,
  implement, review and done. It asserts the records, the snapshot ledger,
  the knowledge entries and that `ari context` carries the decision.
  
  Export `GATE_KINDS` so the guard can read the real list of gates.
  
  The contract comes before the design, not after it: `ari check` and
  `ari approve` need an active task, and the `traceable` check needs the
  contract's criteria to compare the design against.
  
  * test(ariadne): pin the update of an AGENTS.md block from the previous ari
  
  The managed block changed text, so an AGENTS.md written by the previous
  ari must be refreshed in place and flagged until then. Seed AGENTS.md
  with the previous block and assert that `ari doctor` warns with
  `ari init`, that `ari install --check` reports an update and writes
  nothing, and that `ari init` rewrites only the block, reports `updated`
  and then `unchanged`.
  
  * docs(ariadne): document the six skills and the design walk-through
  
  Describe what each skill is for and when it loads, how `ari skills
  install|uninstall|list` and `--skill` behave, what `refused` means, how
  doctor reports a missing or outdated skill, and the order of a designed
  feature: contract, ready, start, design, snapshot, approval,
  implementation and review. The README gains a "Design a feature"
  walk-through, the design notes gain a "Skills" section and the package
  guide's module map lists the new files.
  </details>
- [`5fb7d6f`](https://github.com/r5n-labs/clis/commit/5fb7d6f) feat(ariadne): give agents snapshots over MCP and a session brief (#105)
  <details>
  <summary>Details</summary>

  * feat(ariadne): list the MCP tools in one module
  
  The skills that ari installs name MCP tools, and a test has to check
  that every tool they name exists. A single list gives that test, the
  server and the skill text one source to agree on, so a renamed or
  dropped tool fails a test instead of leaving a skill that points at
  nothing. The three snapshot tools are listed first and implemented in
  the next commit of this branch.
  
  * feat(ariadne): give agents the snapshot tools over MCP
  
  An agent whose context was reset or compacted needs to read its saved plan
  back, and an agent about to change a design needs to save one, without a
  shell. ari_snapshot, ari_snapshot_list and ari_snapshot_show return the
  documents of ari snapshot, ari snapshot list and ari snapshot show: the
  commands now build them through documents.ts, as the other shared commands
  do. Restoring stays with people, so no tool accepts it, and the server
  instructions say so.
  
  The server test compares the listed tools with the one list in tool-names
  instead of keeping a second copy of it.
  
  * test(ariadne): keep human-only operations out of the MCP tool set
  
  The tool set is pinned by name, and every tool carries a read-only hint that
  a test checks. tool-names now also lists the operations that only people may
  run: approve, amend, resolve, trust, install, uninstall, snapshot restore,
  sleep apply and knowledge restore. The test checks that those commands exist,
  that no tool name or argument is their verb and that a guessed tool name is
  unknown, so adding such a tool means changing the list on purpose.
  
  * test(ariadne): check that MCP and the CLI give the same documents through the design flow
  
  The feature pack's flow runs through the stdio server for every step that is
  a tool: ari_new, ari_ready, ari_start, ari_check, ari_snapshot, ari_note,
  ari_context, ari_done and the read tools. A person approves through the CLI.
  Each step runs once as a tool on the repository and once as the --json
  command on a copy of it from just before the step, and the documents and
  the failure flag must be equal once the clocks are left out. Without the
  copy, a tool and a command could drift apart and no test would see it.
  
  * feat(ariadne): add the settings of the session brief
  
  context.briefBytes (default 2000) bounds the brief that the session-start
  hook prints when no task is active, and hooks.brief (default true) switches
  it off. Both are validated with the rest of the configuration, stay out of
  the gates hash and out of the trust digest because they start no process,
  and tests pin the hash of the basic pack and the digest against them.
  
  * feat(ariadne): print a bounded brief when a session starts without an active task
  
  A session that begins in a worktree with no active task used to get nothing,
  so an agent had to guess what to do and which rules held. The session-start
  hook now prints the tasks that can be worked on (active, or ready with their
  dependencies done), the latest snapshot of an active task, and the
  constraints and decisions that have no scope, ranked by id and cut by whole
  lines to context.briefBytes, with a note that counts what was left out. A
  repository without tasks gets one line saying so.
  
  It reads files only: no model, no network, no process. A part that cannot be
  read is left out with a warning on stderr and the hook still allows, as the
  other events do. hooks.brief switches it off. With an active task the output
  is the context pack, exactly as before.
  
  * docs(ariadne): document the snapshot tools, the human-only list and the session brief
  
  The MCP table lists the three snapshot tools and says which tools are marked
  read-only, the operations that have no tool now include snapshot restore,
  sleep apply and knowledge restore, and the example self-check counts fifteen
  tools. The hook reference and the design describe what session-start prints
  without an active task, how it is bounded by context.briefBytes, how
  hooks.brief switches it off and why it fails open.
  
  * feat(ariadne): bound the snapshot scan of the session brief
  
  The brief finds the latest snapshot of an active task by reading entries
  from the newest, and an entry holds a whole contract, designs and a context
  pack. With many entries that belong to finished tasks the scan had no
  limit, which is not what a hook that must answer within its time allows.
  It now reads at most the newest 40 entries, and a test pins that structural
  bound with damaged entries instead of a clock.
  </details>
- [`9f5efdd`](https://github.com/r5n-labs/clis/commit/9f5efdd) feat(ariadne): snapshot a task's plan and context (#104)
  <details>
  <summary>Details</summary>

  * refactor(ariadne): share the ledger id and file helpers with other ledgers
  
  Snapshots will follow the sleep ledger's naming and collision rule, and a
  second copy of the timestamp id pattern, the "-2" suffix logic and the
  ordering would drift from the first. Move them into ledger-files.ts and let
  the sleep ledger use them, and export the schema readers and the artifact
  path expansion that a second ledger needs. Behaviour is unchanged.
  
  * feat(ariadne): add the snapshots configuration section
  
  snapshots.auto (default true) switches the automatic snapshots on or off and
  snapshots.keep (default 25) bounds the entries kept per task. Both are
  validated with the rest of the configuration and stay out of the gates hash,
  so changing them never invalidates a started or finished task; a test pins
  the hash of the basic pack against a configuration that sets them.
  
  * feat(ariadne): snapshot a task's plan and context, and restore its designs
  
  An agent whose context was reset, or a person following a plan that moved
  on, had no way to see what the plan and the context pack were earlier.
  `ari snapshot` saves the contract, stage, the files that the pack's artifact
  gates name, the notes and the rendered context pack to
  <git-path>/ari/snapshots, in the style of the sleep ledger: atomic exclusive
  writes under a lock, strict validation on read, identical state writes
  nothing, and `list` and `show` read it back.
  
  `ari snapshot restore` writes design files back byte for byte, and only
  those: it refuses a done task, a changed contract, any path that is not
  exactly an artifact path of the pack under .ari/designs, a symbolic link
  and an entry whose text does not match its hashes. Each restore is logged
  with the bytes it replaced. Building the context pack for a snapshot
  neither journals a context event nor includes failed-check output, so an
  entry never holds command output.
  
  * feat(ariadne): save snapshots before compaction, on approval and at stage changes
  
  The moments when a plan is most worth keeping are the ones where an agent
  loses context or a human signs a design off. Take a snapshot on the
  pre-compact hook, after `ari approve` records an approval and when `ari done`
  advances a stage, unless snapshots.auto is off.
  
  They are best effort and never decide anything: a failure is a warning on
  stderr, the hook still allows and approve and done finish as before. A
  snapshot that was written adds an optional `snapshot` id to the result of
  approve and done; without one the results are byte-identical, and tests pin
  those shapes.
  
  * feat(ariadne): report damaged snapshots in doctor
  
  A snapshot that cannot be read or no longer matches its hashes, or a
  directory that cannot be written, silently turns the automatic snapshots
  into warnings nobody sees. Doctor now reports each as a warning with the
  command that fixes it, creating nothing to find out.
  
  * docs(ariadne): document snapshots
  
  Describe what a snapshot captures, when it is taken, why a restore only
  touches design files, how it differs from the sleep ledger, the new
  configuration section, the commands and the optional result field, and
  that uninstall leaves the entries alone.
  </details>
- [`ec53eb3`](https://github.com/r5n-labs/clis/commit/ec53eb3) feat(ariadne): add a design gate and the feature pack (#103)
  <details>
  <summary>Details</summary>

  * build(ariadne): raise the bundle budget to 512 KB
  
  The bundle is 379.75 KB against 390 KB, and the next layers add the
  design gates, snapshots, skills and MCP tools, which are mostly text and
  parsing code. Size alone does not make a CLI worse; what users feel is
  startup time and memory, and those budgets (60 ms, 48 MB) stay as they
  are and are checked on every build.
  
  * feat(ariadne): read designs as structure, never as meaning
  
  A design that only has to be long enough is satisfied by filler. The next
  step in making the design stage deterministic is a reader that knows what a
  design is made of, without asking a model.
  
  markdown-sections splits a Markdown file at its level-2 headings. It treats
  fenced code and HTML comments as the Markdown renderers do (a heading inside
  either is not a heading, and a comment that is never closed is named by its
  line), accepts CRLF and a byte order mark, and keeps duplicated headings as
  separate sections so the caller can refuse them.
  
  design holds the design template and the pure check behind the planned
  sections and traceable options: every missing or empty section is named with
  what to do about it, a body that still holds the template placeholder counts
  as empty, and the ids listed under "Acceptance criteria" must be exactly the
  ids of the contract's criteria.
  
  * feat(ariadne): add the feature pack and structured artifact gates
  
  The artifact gate accepts two optional fields in pack YAML. sections lists
  level-2 headings that the file must contain with a body, and traceable makes
  the ids under "Acceptance criteria" match the contract's criteria exactly.
  Every failure of one gate is reported together, each saying what to do, and
  the size check of minBytes still applies. A pack that sets traceable must
  list "Acceptance criteria" in its sections, and an empty or repeated section
  list is refused when the pack is read.
  
  The fields are left out of a gate that does not set them, so the gates hash
  of every existing built-in pack is unchanged and no frozen task needs an
  amendment; a test pins each hash.
  
  The new built-in feature pack has a design stage (artifact with all seven
  sections and traceable, approval, scope) followed by the implement and review
  stages of sdlc. Its instruction tells the agent that the design is the work
  item. sdlc and the other packs are untouched.
  
  * feat(ariadne): scaffold the design template in ari new
  
  Starting a design from an empty file invites filler, so ari new now writes
  .ari/designs/<id>.md from the design template whenever the chosen pack has an
  artifact gate with sections. A project pack that requires more sections than
  the standard seven gets them appended. An existing file is never overwritten,
  and a path that runs through a symbolic link is refused so the template cannot
  land outside the repository.
  
  The JSON result gains a designs list and the text output names each file.
  Packs without such a gate print and return exactly what they did before.
  
  The integration tests drive the real CLI in a temporary repository: scaffold,
  fail on the unedited template with every empty section and criterion, pass
  once filled in, approve, advance, and block when the design or the contract
  changes after approval.
  
  * docs(ariadne): document designs, the feature pack and pack file fields
  
  Describe the Designs section of the design document (why the check is
  structural and what it cannot prove, how approval binds the design bytes and
  how a changed contract is handled), the pack file fields and the new ari new
  output in the reference, the feature pack in the README pack table, and the
  new modules in the package guide.
  </details>
- [`fe518ef`](https://github.com/r5n-labs/clis/commit/fe518ef) feat(ariadne): import the review agent's answers about Argus candidates (#102)
  <details>
  <summary>Details</summary>

  * fix(ariadne): detect agent binaries with the base environment only
  
  ari agents detect and the install and doctor self-checks start each agent
  binary with --version. They passed the whole environment of the caller, so
  every token in it reached binaries that ari knows nothing about, while the
  agents that ari really starts get the base set unless they ask for more.
  Detection now uses the same base set as an agent without env, and still
  clears the git location variables.
  
  * test(ariadne): pin the trust digest and gates hash of review.argus
  
  A trust record and a frozen task hold the SHA-256 of the configuration
  that they covered, so a change in what review.argus contributes to either
  hash would silently untrust or amend every repository that uses it. Pin
  the digests of a cached and a run configuration to literals, so that a
  later key that only some configurations set has to prove that it leaves
  these values alone.
  
  * feat(ariadne): send the review agent's explicit answers about argus candidates to argus
  
  A review agent already sees the argus candidates of a change as leads, but
  what it concluded about them was thrown away. Importing guesses was ruled
  out: a guessed confirmed or false_positive would settle a question that
  nobody checked. This adds a place for explicit answers and imports only
  those.
  
  review.argus.verdicts (and ari review --argus-verdicts and
  --no-argus-verdicts) turns it on, and is off by default. With it on, ari
  asks argus for a review snapshot of the changed files with
  'argus report create --only', reads the candidates and their review IDs
  from that output and from the saved verdict template, and numbers each
  candidate in the prompt with a short prefix of its ID. The section then
  asks for an optional "candidates" array of { id, verdict, rationale } in
  the same JSON object. The array is read after the verdict and leniently:
  a malformed or unknown entry is dropped with a warning, an ID that is
  answered twice is dropped entirely, and nothing in it can change the
  verdict, the findings or the exit status. A review that did not run
  cleanly sends nothing.
  
  After a clean review ari fills a version 2 template with the surviving
  answers, writes it to a temporary directory outside the repository that
  is removed on every path including an interrupt, and runs
  'argus verify --import' through the guarded process with the environment
  of cached mode, so with no model credential and no model request. The
  reviewer model is the agent's model when it has one, never an invented
  identity. Argus stays authoritative: its rejection is a warning and the
  review's result is kept. The working tree is compared again after the
  import.
  
  The trust subject lists the snapshot and the import commands, the key is
  added to the hashed configuration only when it is true so that the trust
  digest and the gates hash of every existing configuration are unchanged,
  and the code that starts argus moves into its own module, so that the
  evidence and the import share one guarded start.
  
  * test(ariadne): round-trip an explicit answer through the real argus
  
  The fake argus proves what ari sends; only the real one proves that argus
  accepts it. Run the built-from-source argus against a local model server,
  prime its cache, let the review agent answer the candidate by the ID in
  its prompt, and check that the snapshot, the template and the import fit
  together: the verdict is stored with the agent's model, argus reports it
  as verified on the next snapshot, and the settled candidate is no longer
  offered to the next review.
  
  * docs(ariadne): document the answers about argus candidates
  
  Replace the note that importing verdicts is a follow-up with what now
  exists: the opt-in key and flags, where the candidate IDs come from, what
  the reviewer may add and how strictly it is read, when the answers are
  sent and what argus does with them, and the JSON result. Explain in the
  design why an imported verdict needs an explicit answer per candidate, and
  state in SECURITY.md that nothing new leaves the machine: neither the
  snapshot nor the import makes a model request or gets a credential.
  </details>

</details>

## 2026-12-02 - @r5n/argus@0.5.0, @r5n/ariadne@0.4.0

**Packages**
- ✨ `@r5n/argus` 0.4.1 → 0.5.0
- ✨ `@r5n/ariadne` 0.3.0 → 0.4.0

### 🪨 Features
**Packages:** `@r5n/argus` · `@r5n/ariadne`

<details>
<summary>Commits (5)</summary>

- [`6d15381`](https://github.com/r5n-labs/clis/commit/6d15381) feat(ariadne): add Argus candidates as opt-in review evidence (#99)
  <details>
  <summary>Details</summary>

  * feat(argus): limit check, run and report create to files with --only
  
  A caller that reviews a change wants answers for the files it touched, not
  for whatever comes first in plan order: with --limit 25 and a cold cache,
  `argus run` spends all 25 requests on the alphabetically first files. --only
  takes project-relative globs, one per line (the option parser rejects
  repeated options), and drops targets in the planner after their fingerprints
  exist, so no input, question or review identity changes and answers saved by
  a filtered run serve the full plan. Related files outside the filter still
  supply context. Verify keeps planning the whole project so that imported
  verdicts always find their checks.
  
  * feat(ariadne): configure argus candidates as opt-in review evidence
  
  review.argus names the argus config, the command to start (default argus),
  a mode (cached reads answers that argus already holds, run asks the model
  for missing ones, bounded by limit), a byte cap for the prompt section and an
  optional timeout. Nothing changes for a configuration without it: the field
  is left out of the parsed config, so the gates hash and the trust digest of
  such a configuration are byte-identical to before (both pinned by tests).
  
  The block starts a process, so the trust subject covers every field of it and
  the trust prompt lists the command with the variables argus would receive and,
  in run mode, that source code goes to the model endpoint. The gates hash covers
  it too: dropping the evidence of a review mid-task now needs an amendment.
  
  * feat(ariadne): collect argus candidates for the changed files through a guarded process
  
  A review may show the reviewer what a decision model flagged, but only
  through a process boundary: argus is started like any other configured
  command, so it passes the trust guard, gets a minimal environment and a
  timeout, and its output is validated rather than believed.
  
  runTrustedProcess is split out of runAgentProcess so that agents and argus
  share the one choke point that checks trust. The environment is the base set
  plus TYPESAFE_API_URL (it decides which cached answers match), and only in
  run mode the model credentials, by name.
  
  Argus must not write into the tree that the review compares before and
  after, so its state directories have to sit outside the repository or be
  ignored by git, and a changed tree stops the review.
  
  * feat(ariadne): add argus candidates to the review prompt and ari review --argus
  
  The candidates go into the prompt as one labelled section, cut to a byte
  cap inside the existing prompt budget, with every field on a single line so
  that a hostile identifier cannot add a heading or an instruction. The
  verdict format and the fail-closed rules are untouched: the section is
  context, and an argus that is missing or broken gives the review that
  existed before, with a warning.
  
  --argus insists on the evidence and fails with a hint when argus cannot
  answer, --no-argus leaves it out of one run. A trust, placement or
  working-tree failure is never degraded to a warning, because the review's
  tree comparison would no longer mean anything.
  
  The tests drive the real CLI with a fake argus on a subprocess PATH, plus one
  run against the real argus and a local endpoint.
  
  * docs(ariadne): document argus candidates as review evidence
  
  Say why the candidates are evidence and not a gate, what runs with which
  environment, what leaves the machine in run mode, and why verdict import
  stays a follow-up. SECURITY.md lists the argus command among the commands
  that the trust record pins and run mode among the things that leave the
  machine.
  
  * docs(argus): describe using argus from ariadne
  
  Explain the cached and run modes, the environment that argus gets, why --only
  keeps run mode cheap and what happens when argus cannot answer.
  </details>
- [`ce71eec`](https://github.com/r5n-labs/clis/commit/ce71eec) feat(ariadne): add doctor, install --check and uninstall (#98)
  <details>
  <summary>Details</summary>

  * fix(ariadne): block a target whose settings file cannot be read instead of stopping the install
  
  Detecting the install state read every agent's hooks and MCP file in one
  step, so a hand-edited file that is not valid JSON, or one that ari may
  not read, made 'ari install' stop for every agent with a single error.
  Each target now reports its own problem, as the rest of the state
  already did: the target is blocked and skipped with the reason, and the
  other targets are installed as usual.
  
  The state detection also exposes the user-scope targets on their own, for
  commands that have no repository to look at.
  
  * refactor(ariadne): name a temporary index after the repository that made it
  
  A temporary index copies a repository's index, and nothing in the copy
  says whose it is, so a directory that a killed process left behind could
  not be tied to a repository. The directory name now carries a short tag
  derived from the repository's real path, after the existing ari-index-
  prefix. Base worktrees already say whose they are through their .git
  link, so only their prefix moves into the same module.
  
  * feat(ariadne): add ari doctor, a read-only check of the whole setup
  
  People had no way to ask whether an installation still works short of
  running 'ari install' again, which writes. 'ari doctor' reads only and
  answers one line per check: ari on PATH and its version, git, the
  configuration, trust, each installed hook, MCP server and skill against
  what this ari would write, the git hooks, the MCP handshake, receipts
  against their files, the agent binaries, the active-task pointer and
  unreadable tasks, interrupted runs' leftovers in the temporary directory,
  and whether sleep is due. It reuses the install state detection and the
  self-check, so the two cannot disagree.
  
  Every warning and failure names the command that fixes it; where the fix
  is a hand edit it names the file and ends with the command that checks
  again. A warning never fails the run; a failure exits 1. Outside a
  repository it checks the user-scope integrations and says which checks it
  skipped and why. Leftovers are reported, never deleted.
  
  * feat(ariadne): add ari install --check so CI can assert the setup
  
  --dry-run shows what would change but always exits 0, so a pipeline could
  not tell a current setup from a drifted one. --check plans exactly as
  --dry-run does, honours the same flags and the same non-interactive rules,
  then runs the self-check on everything that is installed and current. It
  writes nothing and exits 1 when any file would change or any check fails.
  
  The result is printed as doctor-style lines, with one 'install plan' line
  that carries the command that would bring the setup up to date, and the
  JSON report gains a 'check' field.
  
  * test(ariadne): share the fixture that fakes agents and git on PATH
  
  The doctor and --check tests each built the same directories of fake agent
  binaries and a git symlink, and the same PATH. One helper now owns both,
  so a new install test starts from three lines instead of twenty.
  
  * feat(ariadne): tell people how to undo an install and how to get back to work
  
  After 'ari install' people were left with a list of files and no way back.
  Every installed row of the report now carries 'undo', the command that
  reverses exactly that row (rows that were planned, skipped or failed carry
  none), and the report gains 'resume', the commands that lead back to work
  taken from what is really there: 'ari next', 'ari list' once a task exists,
  'ari context' while one is active here, 'ari start <id>' for an active task
  that no worktree holds, and 'ari sleep' or 'ari sleep --undo' when memory is
  over budget or a consolidation can be undone.
  
  The text report ends with a 'To undo' block, which also says what an
  uninstall keeps, and a 'To get back to your tasks' block.
  
  * refactor(ariadne): decide what an uninstall does before doing it
  
  Each uninstaller read the file, decided and wrote in one step, so nothing
  could say what an uninstall would do without doing it. The decision is now
  a function of the file's text and its receipt, and the write goes through
  a file view that is either the disk or an in-memory overlay. The git hooks
  get the same split.
  
  Two behaviours change on the way. A receipt is dropped after the file is
  changed rather than before, so a failed write keeps the receipt that a
  retry needs. A receipt for a file that holds no ari entries any more is
  dropped too, where it used to stay behind as a stale record.
  
  * feat(ariadne): add ari uninstall, the mirror of ari install
  
  Undoing an install meant knowing each layer's command and running them in
  the right order. 'ari uninstall' removes the agent hooks, MCP servers,
  skills and git hooks that ari installed, newest layer first, through the
  per-layer uninstallers, so every file that ari edited comes back byte for
  byte from its receipt, a file ari created is removed, and a file that was
  edited after the install loses only ari's entries.
  
  It reports one row per target (removed, restored, unchanged, skipped with
  a reason, failed with a reason and a hint), carries on after a failure and
  then exits 1, and lists what it keeps with the manual way to remove it:
  the .ari directory, the AGENTS.md block, the state under the git directory
  and the trust record. --dry-run previews the same rows through an in-memory
  copy of the files, so a hooks file and an MCP file that share a path
  preview as they would apply. In a terminal it shows the plan and asks
  once; without one it needs --yes or --dry-run, as install does. --scope
  user works outside a repository.
  
  * feat(ariadne): keep agents from uninstalling their own guardrails
  
  An agent that is stopped by a hook could run 'ari uninstall' or 'ari hooks
  uninstall' and remove the hooks that stop it. The before-shell policy now
  denies both next to 'ari approve' and 'ari trust', and says that a person
  has to run them. 'ari mcp uninstall' and 'ari skills uninstall' stay
  allowed: they remove what an agent can use, not what guards it.
  
  * fix(ariadne): name the removal command for Claude Code's user-scope MCP server
  
  The skipped row of 'ari uninstall --scope user' reused install's hint,
  which tells people to add the server. It now names 'claude mcp remove
  --scope user ari'.
  
  * docs(ariadne): document doctor, install --check, the install summary and uninstall
  
  The reference gains the 'ari doctor' and 'ari uninstall' sections, the
  '--check' option and the 'undo', 'resume' and 'check' fields of the install
  report. The design explains how the three commands share install's
  detection, why uninstall removes layers in reverse order, the temporary
  directory naming that lets doctor attribute leftovers, and the new shell
  hook denials. The README quick start mentions them.
  
  * refactor(ariadne): name the one-hour limit and stop exporting what only its module uses
  </details>
- [`c6f520a`](https://github.com/r5n-labs/clis/commit/c6f520a) feat(ariadne): make sleep traceable, reversible and rehearsed (#97)
  <details>
  <summary>Details</summary>

  * feat(ariadne): log every sleep pass and apply in a ledger
  
  Sleep rewrote knowledge and deleted journals with no record of what it
  had done, so a surprising change could not be traced or reviewed. Every
  deterministic pass and every --apply now writes one JSON entry under
  <git-path>/ari/sleep/, recording what was pruned, archived (with the
  reason), created (merge or promotion), the SHA-256 of the proposal file
  and the SHA-256 of each knowledge file it wrote or archived. Archived
  files also carry their original bytes, which is what a later undo
  restores.
  
  The entry is written exclusively and atomically under a dedicated lock,
  using a new generic withLock beside the per-task record lock. The sleep
  module is split along its seams (candidates, proposal, usage, changes,
  apply) so that no file approaches the size limit, and the proposal
  accepts an optional top-level reason that the ledger keeps.
  
  * feat(ariadne): rehearse a sleep proposal against recent tasks before applying it
  
  An agent proposal could archive or merge an entry that a recent task had
  just relied on, and nothing checked that before the file was written.
  Before --apply changes anything, the proposal is now simulated against
  the last N done tasks (knowledge.rehearsalTasks, default 10): every
  knowledge id such a task used must stay active or have an active
  successor, following supersededBy and the reverse supersedes links. If
  one does not, the command refuses, names the entry and the task, and
  changes nothing, unless --force is passed. 0 switches the rehearsal off.
  
  The new setting lives in the knowledge section, which is outside the
  gates hash, and a test pins that the hash of a frozen gate set does not
  move when the section changes. The constraint and decision protections
  are unchanged.
  
  * feat(ariadne): add --dry-run to ari sleep and to ari sleep --apply
  
  Reviewing a proposal meant applying it and then reading the ledger. Both
  the deterministic pass and --apply now accept --dry-run, which runs the
  same checks and the same planning code (including the rehearsal), prints
  what would be created, archived and replaced with a small changed-lines
  diff of each entry, and writes nothing, not even the ledger.
  
  The preview shares one planning core with the real pass: journals are
  folded in memory, and new ids are allocated against a copy of the taken
  ids instead of creating files, so a test can assert that the preview
  equals what the real pass then does.
  
  * feat(ariadne): undo a sleep pass byte for byte and restore a single entry
  
  A ledger that can only be read does not make sleep safe. ari sleep --undo
  [<id>] now reverses one ledger entry (the given one, or the latest that
  changed knowledge and is not undone yet): archived files are written
  back from the bytes the ledger holds, files the entry created are
  removed, and promoted notes are reopened. It acts only on files still
  exactly as the entry left them, judged by SHA-256. If any file was
  edited, deleted or archived again since, it refuses, names the file with
  a hint and changes nothing. The undo is a ledger entry of its own, so the
  history stays append-only.
  
  ari knowledge restore <id> gives back a single archived entry, from the
  ledger when it still holds the original bytes and otherwise by marking
  the entry active, so it also covers entries archived by hand.
  
  Pruned journals cannot be restored; the undo lists them and leaves them
  deleted, which keeps journal pruning out of undo by design.
  
  * feat(ariadne): add a pure sleep-due signal and ari sleep --if-due
  
  Callers that want to sleep only when it pays had to guess. sleepDue in
  services/sleep-due.ts is a pure function from facts (journals of done
  tasks, active bytes against the budget, candidate counts) to an answer
  with its reasons, and readSleepFacts gathers those facts. ari sleep
  --if-due runs the pass only when sleep is due and otherwise prints that
  nothing is due and exits 0. It combines with --dry-run and is refused
  together with --apply or --undo.
  
  * feat(ariadne): optionally run the sleep pass when an agent stops
  
  Memory was consolidated only when a task finished, before compaction or
  by hand. knowledge.sleepOnStop (default false) lets the stop hook run
  the pass too. It fits the hook rules: it runs only after the stop was
  allowed, never while ari still blocks the agent, and a failure becomes a
  warning on stderr with the stop allowed, like every event that does not
  decide permissions.
  
  The trigger fires only for work the pass can do on its own, a journal of
  a done task or an exceeded budget. A candidate backlog needs an agent's
  judgement, and skipping the candidate search keeps an ordinary stop
  cheap. The setting sits in the knowledge section, outside the gates
  hash, and the existing pin test now covers it.
  
  * docs(ariadne): document the sleep ledger, undo, rehearsal and dry run
  
  The sleep section of the design now explains the rehearsal, the dry run,
  the ledger, the undo, the due signal and the stop trigger, and says
  plainly what is borrowed from the sleep framework (consolidation after
  an awake phase, pruning after consolidation, rehearsal, small edits that
  name the failure behind them, full logs) and what is not (weight updates
  and synthetic dreaming). The command reference gains a sleep section
  with every option, the JSON shapes and the two new settings, and the
  hook table describes the optional stop behaviour. The README and the
  package guide mention the new behaviour in one line each.
  
  * docs(ariadne): cite the sources behind the sleep design
  
  The borrowed-ideas table named weight-space programming without a source.
  Link both sources and say that the mapping of the second one onto knowledge
  entries is this project's own, because the article does not cover agent memory.
  </details>
- [`ff87640`](https://github.com/r5n-labs/clis/commit/ff87640) feat(ariadne): minimal agent environment and per-machine trust for repository commands (#96)
  <details>
  <summary>Details</summary>

  * feat(ariadne): start agents with a minimal environment unless they opt in to inherit it
  
  An agent without an env field used to receive the whole environment of the
  ari process, so every token in the user's shell reached a configured agent
  command, including one that a cloned repository had defined. The default is
  now the small base set (HOME, PATH, locale, terminal and XDG variables) plus
  the variables that env names. The new inheritEnv option passes everything,
  except git's location variables, and is rejected together with env.
  
  The field is only present on an agent that sets it, so the gates hash of a
  configuration that does not use it is unchanged; a test pins the hashes of
  review agents with and without env. Choosing inheritEnv on the review agent
  does change the hash, like every other setting of that agent.
  
  Behaviour change: an agent that relied on inheriting variables must list them
  in env, or set inheritEnv to true. ari agents list reports inheritEnv.
  
  * feat(ariadne): add a per-machine trust record for the commands that .ari makes ari run
  
  .ari/config.json, and the command gates of .ari/packs, can start processes:
  agent commands, review.command, regression.setup and command gates. A
  repository that someone else wrote should not be able to run them on a
  machine that never agreed to.
  
  The record lives in ~/.ari/trust, one private file per repository, keyed by
  the real path of its root. It pins the SHA-256 of the canonicalised
  executable part of the configuration: every agent entry, review.command,
  regression.setup and the command gates of project packs. Routing, the
  default pack and every other setting stay outside it, so changing them
  keeps the trust. A corrupt record, or one that names another path, counts
  as no trust. HOME redirects the directory, as it does for the receipts.
  
  ARI_TRUST_CONFIG=1, and only 1, is the explicit opt-in for environments
  such as CI. Nothing reads these records yet; the next commits enforce them.
  
  * feat(ariadne): refuse to run the commands of an untrusted .ari configuration
  
  ari run, ari review, the review gate, regression.setup, review.command and
  the command gates of project packs started whatever a cloned repository's
  configuration said. They now pass one guard before the process starts:
  ARI_TRUST_CONFIG=1, or a record from ari trust that matches the pinned
  commands, or a yes at a terminal prompt whose default is no. Anything else
  fails with a typed ConfigNotTrusted error that names ari trust and the
  variable, before a task starts, a snapshot is made or an attempt is spent.
  
  Agents go through runAgentProcess; shell commands from the configuration go
  through runConfigSpecs, so a new gate cannot forget the check. Contract
  checks and invariants keep package-script trust and are not gated, so
  reading commands, ari verify, the git and agent hooks, the MCP read tools
  and gates that only run contract checks work in an untrusted repository.
  
  ari trust shows the commands with the environment each agent gets, grants
  trust with a prompt or --yes, and revokes it with --revoke. Test
  repositories opt in through ARI_TRUST_CONFIG so existing agent tests run
  unchanged; the new tests switch it off and cover refusals, the commands
  that stay open, the record lifecycle and the terminal prompt.
  
  * feat(ariadne): keep trust across the configuration edits that ari makes itself
  
  ari init, ari install and ari agents add or remove rewrite
  .ari/config.json, which changes the pinned commands and would make the
  user trust their own setup again. They now record trust for the result
  when the configuration was trusted, or started no command, before the
  edit, or when .ari did not exist yet.
  
  When the configuration already carried commands that nobody trusted, for
  example a cloned repository, the edit is made and nothing is recorded, so
  a routine ari command cannot vouch for a hostile configuration.
  
  * feat(ariadne): keep ari trust out of the hands of agents
  
  ari trust records that a person has read the commands in .ari/config.json.
  An agent that runs ari trust --yes would grant itself the trust that the
  record exists to withhold, so the shell hook denies it as it denies
  ari approve, and the skill lists it among the commands for people and
  tells agents what to do when a command fails with ConfigNotTrusted.
  
  The hook is early feedback and does not resolve shell code, so the trust
  record itself, not the hook, remains the check that decides.
  
  * docs: add a security policy and document ariadne's trust model
  
  The repository had no security policy. SECURITY.md names the supported
  packages, says how to report a vulnerability through GitHub's private
  reporting, states what each tool runs on the user's machine, and lists
  what leaves it: the contract and a diff of up to about 120 KB sent to a
  review agent, and the source context that argus sends to its model
  endpoint.
  
  The ariadne reference and design notes now describe the trust record for
  .ari commands: what it pins, where it is enforced, which commands it
  never blocks, and, plainly, that contract checks and invariants keep
  package-script trust and are not covered. They also document the minimal
  agent environment and its inheritEnv opt-in.
  
  * docs(ariadne): link the security policy by its full URL
  
  The design notes ship in the npm package, where a relative link to the
  repository root does not resolve; the README and the reference already
  use full URLs.
  
  * chore(ariadne): raise the bundle size budget to 390 KB
  
  The 315 KB budget was set with about 5% headroom when the MCP server, skills,
  agent routing and guided install landed. The work that follows (the trust
  record, the sleep ledger with undo and rehearsal, doctor and uninstall, and the
  optional Argus evidence for reviews) is real functionality and takes the bundle
  to 372 KB, so every build from the trust record onwards would fail the budget.
  390 KB keeps about the same headroom. Startup and memory budgets are unchanged.
  </details>
- [`439f1fb`](https://github.com/r5n-labs/clis/commit/439f1fb) feat(argus): send decision-model requests to a custom endpoint (#95)
  <details>
  <summary>Details</summary>

  * feat(argus): send decision-model requests to TYPESAFE_API_URL
  
  Teams that front TypeSafe with a gateway, or run a compatible System One
  service themselves, could not point Argus at it. TYPESAFE_API_URL now
  replaces the default endpoint for TypeSafe models.
  
  The value is read from the environment only. It is deliberately not a
  configuration field: .argus/config.json normally lives in the reviewed
  project, so a hostile repository could otherwise redirect the API key
  and the selected source code. Planning commands and the client share one
  validator that accepts absolute https URLs (http only for localhost,
  127.0.0.0/8 and ::1) and rejects userinfo, query strings, fragments and
  embedded whitespace without echoing the value. Redirects stay disabled
  and responses still go through the same validator.
  
  Answers from a custom URL must not mix with answers from the default
  endpoint. The normalised URL now joins the question fingerprint, the
  request identity used by receipts and the benchmark response cache, but
  only when a custom URL is set, so existing caches keep their bytes.
  
  * docs(argus): document the TYPESAFE_API_URL custom endpoint
  
  Sending source code to an arbitrary URL is a trust decision, so the
  documentation says plainly that the URL must speak the System One
  protocol, that source code and the API key are sent there, why the
  variable is environment-only and which URL forms are rejected. It also
  records how custom endpoints keep their own cache identity while the
  default identity stays unchanged.
  </details>

</details>

## 2026-12-01 - @r5n/argus@0.4.1, @r5n/ariadne@0.3.0, @r5n/atlas@0.7.1, @r5n/cli-core@0.7.1, @r5n/hydra@1.1.1, @r5n/sisyphus@0.15.0, @r5n/tools@0.5.0

**Packages**
- 📦 `@r5n/argus` 0.4.0 → 0.4.1
- ✨ `@r5n/ariadne` 0.2.0 → 0.3.0
- 📦 `@r5n/atlas` 0.7.0 → 0.7.1
- 📦 `@r5n/cli-core` 0.7.0 → 0.7.1
- 📦 `@r5n/hydra` 1.1.0 → 1.1.1
- ✨ `@r5n/sisyphus` 0.14.0 → 0.15.0
- ✨ `@r5n/tools` 0.4.0 → 0.5.0

### 🪨 Features
**Packages:** `@r5n/ariadne` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (2)</summary>

- [`a8a757f`](https://github.com/r5n-labs/clis/commit/a8a757f) feat(ariadne): add an MCP server, skills, agent routing, cross-model review and a guided install (#92)
  <details>
  <summary>Details</summary>

  * feat(ariadne): serve the task loop to agents over MCP
  
  Agents that speak the Model Context Protocol had to drive ari through a
  shell. 'ari mcp serve' is a hand-written stdio server that exposes the
  loop as tools: next, list, show, new, ready, start, check, done, note,
  context, block and knowledge search. Approve, amend and resolve stay
  human-only, as the hook policy already demands.
  
  The server is dual-era. Modern clients (protocol 2026-07-28) send their
  version and capabilities in every request's _meta and may call
  server/discover; legacy clients negotiate 2025-11-25 down to 2024-11-05
  through initialize. Unsupported versions get the supported list.
  
  Each tool returns the same JSON document as the matching --json command
  and sets isError where the command would exit non-zero, so the command
  results are now built in one place, services/documents.ts, for both.
  Tool calls run one at a time, find the repository from the client's
  working directory, and stdout carries only protocol messages.
  
  * feat(ariadne): register the MCP server with agents
  
  Adding ari's server to an agent meant editing a different file in a
  different format for each one. 'ari mcp install --agent <name>' writes
  the entry for Claude Code (.mcp.json), Codex CLI (.codex/config.toml in
  the project or home), Gemini CLI (.gemini/settings.json) and Cursor
  (.cursor/mcp.json), and 'ari init --mcp' does the same at set-up.
  
  It gives the same guarantees as 'ari hooks install': it merges into the
  existing file, a second run changes no byte, and uninstall restores the
  original bytes from a receipt or, after later edits, removes only ari's
  entry. Codex's TOML is edited as a marked block that is parsed with
  Bun.TOML before it is written, so ari refuses rather than corrupts a
  file it cannot extend. A server named "ari" that ari did not write is
  never replaced. Claude Code keeps user-scope servers in its own state
  file, so that scope is left to 'claude mcp add'.
  
  The receipts and file plumbing from the hook installer are generalised
  so the skills installer can share them.
  
  * feat(ariadne): install an ariadne skill for agents
  
  The AGENTS.md block teaches the loop in eight lines, which is all a
  file read on every turn can afford. Agents that load skills on demand
  can carry more: 'ari skills install --agent <name>' writes an ariadne
  SKILL.md that also covers writing a contract, what each gate means, the
  memory commands and what only people may do, and its description
  triggers whenever the repository has an .ari/ directory.
  
  The skill goes where each agent documents that it looks: Claude Code's
  .claude/skills, Codex CLI's .agents/skills, Gemini CLI's .gemini/skills
  and Cursor's .cursor/skills, in the project or the home directory.
  'ari init --skills' installs it at set-up. The text comes from one
  template module, and a test fails when it names a command or an option
  that the CLI does not have.
  
  Install and uninstall share the MCP installer's command factory and
  receipts: a second install changes nothing, an edited copy is brought
  back to the current text, a skill of the same name that ari did not
  write is refused, and uninstall removes the file and the directories it
  leaves empty.
  
  * feat(ariadne): add agent presets and route stages to agents
  
  'ari run' needed a hand-written agent command in .ari/config.json and
  one agent for every stage. 'ari agents add claude|codex|gemini' writes
  an entry with each agent's documented least-privilege, non-interactive
  flags (acceptEdits, workspace-write, auto_edit, and read-only variants
  for reviewers), never a permission-bypass flag, and validates the whole
  configuration first while keeping its other keys, formatting and
  $schema. 'ari agents list', 'remove' and 'detect' complete the group;
  detect runs nothing but '<binary> --version'.
  
  An agent entry may now carry a model (substituted for {model} or passed
  through its modelFlag), an allow-list of environment variable names, a
  timeout that stops its process group, a separate reviewCommand, and
  roles. A new routing section picks the agent and model per stage, so
  'ari run' without --agent can let one agent write the failing tests and
  another make them pass; --agent and --model still override it. Unknown
  agents and agents without the needed role are validation errors that
  name the path, and ari checks every routed command before it starts a
  task. Each turn of the run report now names its agent, model and
  whether it timed out.
  
  * feat(ariadne): review a task's change with an agent
  
  A review gate could only run a shell command, so teams that wanted a
  second model to judge an agent's work had to script it themselves and
  had no guarantee that the reviewer left the change alone.
  
  'ari review' and 'review.agent' run a configured agent's read-only
  review command in a temporary worktree at a snapshot of the working
  tree, with the contract and the diff since the task's base in the
  prompt. The agent must answer one strict JSON verdict. The review fails
  closed on a non-zero exit, a timeout, oversized or malformed output, a
  pass with blocking findings, or any change to the copy or the real
  tree, and the gate records the findings and the run in the evidence.
  
  review.command and review.agent are alternatives, and the gates hash
  covers the reviewer's configuration only when review.agent is set, so
  records frozen before review agents existed keep their hashes. An
  agent's env allow-list no longer lets git's location variables
  through, since they would point a reviewer back at the real
  repository. The bundle budget grows to 265 KB for the new commands.
  
  * docs(ariadne): document the MCP server, skill, agents and review
  
  The new commands and configuration keys only help if people and agents
  can find them and trust what they do. The reference describes every
  command, flag, JSON document and file format with the agents and the
  documents each format was checked against; the design records how the
  MCP server, the installers' receipts, routing and the fail-closed
  review fit the existing principles; the README shows a realistic set-up
  in which Claude Code implements, Codex reviews on another model and
  Gemini CLI gives a second opinion.
  
  * feat(ariadne): add a guided 'ari install'
  
  Setting ari up took five commands (init, hooks, mcp, skills, agents)
  and knowledge of which agents read each other's files. 'ari install'
  does it in one step: it shows what is already installed, finds the
  agents on PATH, asks what to install, warns before anything would run
  twice or clash with a git hook manager, shows every file it will
  create or update, and writes only after one confirmation.
  
  A pure planner turns the detected state and the answers into ordered
  targets, so the warnings and defaults are tested without a terminal.
  Every target is first applied to an in-memory copy of its files, so a
  failure that can be predicted writes nothing; then the existing
  installers write in a fixed order and stop at the first failure,
  keeping their receipts so the uninstall commands still restore bytes.
  A self-check starts 'ari mcp serve' and reads each file back.
  
  Without a terminal it never asks: flags answer every step, --yes takes
  the recommended defaults, and missing flags are a usage error that
  names them. The bundle budget rises to 315 KB because the command
  brings in the prompt helpers.
  
  * docs(ariadne): document 'ari install'
  
  The quick start now begins with the guided setup, and the reference
  describes its steps, flags, the meaning of --yes, the failure rules
  and the JSON report, so scripts can rely on them. 'ari init' and the
  per-target commands stay documented as the building blocks.
  </details>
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

</details>

## 2026-12-01 - @r5n/argus@0.4.0, @r5n/ariadne@0.2.0, @r5n/atlas@0.7.0, @r5n/cli-core@0.7.0, @r5n/hydra@1.1.0, @r5n/sisyphus@0.14.0, @r5n/tools@0.4.0

**Packages**
- ✨ `@r5n/argus` 0.3.6 → 0.4.0
- ✨ `@r5n/ariadne` 0.1.0 → 0.2.0
- ✨ `@r5n/atlas` 0.6.6 → 0.7.0
- ✨ `@r5n/cli-core` 0.6.1 → 0.7.0
- ✨ `@r5n/hydra` 1.0.0 → 1.1.0
- ✨ `@r5n/sisyphus` 0.13.3 → 0.14.0
- ✨ `@r5n/tools` 0.3.1 → 0.4.0

### 🪨 Breaking changes
**Packages:** `@r5n/argus` · `@r5n/sisyphus` · `@r5n/atlas` · `@r5n/cli-core` · `@r5n/hydra` · `@r5n/tools`

<details>
<summary>Commits (4)</summary>

- [`d7b7eea`](https://github.com/r5n-labs/clis/commit/d7b7eea) feat(argus)!: cut the memory and parsing cost of reviews (#84)
  <details>
  <summary>Details</summary>

  Checking this repository with the all preset peaked at 2.3 GB, report
  list read whole snapshots and TypeScript selection followed every
  target's closure anew. Planning now parses each unchanged baseline file
  once, shares source files between the baseline and the working tree,
  drops replaced contexts and hashes them from a stream. A saved snapshot
  gets a small index that report list reads instead of the snapshot body.
  
  The cache lock registers its signal handlers before the lock file
  exists, so a signal that arrives in between can no longer leave it
  behind.
  
  BREAKING CHANGE: report list reads only snapshots that have an index;
  older ones are listed after report create runs again. Verdict evidence
  that is reached through a symlink or holds a NUL byte in its first
  8 KiB no longer matches. Unresolved TypeScript expressions are
  shortened, so affected cached answers are evaluated again.
  </details>
- [`bf4b0ff`](https://github.com/r5n-labs/clis/commit/bf4b0ff) feat(argus)!: scale reviews linearly and keep state small (#81)
  <details>
  <summary>Details</summary>

  * feat(argus)!: scale reviews linearly and keep state small
  
  Translation context, literal usages, comment attribution, GDScript
  member checks and TypeScript symbol resolution now build each index
  once per project instead of per target. A localised Godot fixture with
  2,000 keys in three locales drops from 5.2 s to 1.3 s, and doubling it
  now roughly doubles the time instead of quadrupling it. On this
  repository check uses 38 per cent fewer instructions and 300 MB less
  peak memory, and web-tree-sitter sibling walks go through a cached
  index because its getters are linear in the child position.
  
  `run` batches pending requests once per plan state instead of four
  times. Change collection reads the baseline through one
  `git cat-file --batch`. Run reports are compact result indexes kept to
  the newest `keepRunReports`, and request files become small receipts
  unless `keepRequestPayloads` is set. The snapshot manifest detects
  binaries from their first 8 KiB and hashes in a stream. On the all
  preset `check --json` writes 15 MB instead of 65 MB and peaks at 1.8 GB
  instead of 2.9 GB.
  
  The TypeScript and TSX grammars are rebuilt with a compatibility patch,
  so variance annotations, const type parameters and accessor fields no
  longer abort a scan. Syntax failures carry `_tag` SyntaxNotUnderstood,
  and Godot resource scopes describe what is actually attached.
  
  BREAKING CHANGE: `report create --llm --batch N` is removed; use
  `argus report batch N --snapshot <id>`, which shares the numbering of
  `report create --llm`. `report create --llm --summary` now saves the
  snapshot. The JSON index replaces `contextReview.unresolved` with
  `{expanded, note, notes, unresolvedCount}` and drops per-result
  instructions. Request IDs derive from the model, questions and context
  fingerprint, and earlier request files are not recovered. Snapshot and
  some resource-context identities change, so affected questions are
  evaluated again.
  
  * docs: describe the split release path, provider settings and Argus state
  
  Record the release step modules, non-interactive network Git, self-hosted provider settings, Argus snapshot hand-off and retention, and the structural-counter rule for performance tests.
  </details>
- [`0fb3d1e`](https://github.com/r5n-labs/clis/commit/0fb3d1e) feat(sisyphus)!: split the release orchestrator and make every roll recoverable (#80)
  <details>
  <summary>Details</summary>

  ReleaseOrchestrator.ts had grown to 993 lines. It is now a 140-line facade
  over a shared release session and one module per step: preflight,
  ledger plan, local commit and tags, npm artefacts, publish, push and
  push reconciliation, provider release, resume, abort and rollback.
  
  Every read-only check now runs before the release commit and tags
  exist, including the push destination, provider, registry, existing
  tags and source cleanliness, and `roll --dry-run` runs the same checks.
  A push the remote rejected before any ref landed is recorded as not
  applied, so it can be resumed or aborted, and `--abort` really discards
  the release commit and its tags while nothing external has happened.
  Network Git never waits on a credential prompt in --json, --yes, CI or
  non-TTY runs. The ledger hashes each artefact once instead of on every
  write and re-verifies it before publishing.
  
  Self-managed GitLab, GitHub Enterprise and SSH host aliases work through
  a validated `provider` setting, carried through pull requests, release
  PRs, changelog links and release pushes. `changelog.append` is honoured,
  empty changesets are skipped by `migrate`, release PR updates are
  serialised per base branch, and create-stone jobs no longer run
  `bun install`, which could dirty the lockfile and break the stone push.
  
  BREAKING CHANGE: `roll --dry-run` reports `status: "blocked"` and exits 1
  when preflight fails. `roll --abort` discards the release commit and
  tags. `roll --preview --json` replaces `changelogFiles` with
  `preview: { kept, changelogs }`, and `--keep` keeps the preview files.
  Preflight refuses existing release tags, missing push targets, detached
  HEADs and dirty npm sources before changing anything. `changelog.append`
  now applies and defaults to false; configs that set it to true get
  oldest-first changelogs. Unknown provider hosts fail with
  `ProviderNotDetected` until `provider` is configured. The GitHub
  create-stone workflow moves release PR updates into their own job.
  </details>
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
  127/126 when the command cannot run.
  Ctrl-C from a terminal reaches the child once and other signals are
  forwarded.
  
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

</details>

### 🪨 Breaking changes
**Packages:** `@r5n/argus` · `@r5n/atlas` · `@r5n/cli-core` · `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`5056f03`](https://github.com/r5n-labs/clis/commit/5056f03) fix(core)!: end every command through one exit point (#85)
  <details>
  <summary>Details</summary>

  A command that was cancelled, crashed outside its own promise, or wrote
  to a reader that went away could end with the wrong exit code, leave
  output truncated, hang at full CPU or print a second JSON document.
  
  - Signals during a spinner end the process, and the spinner no longer
    touches stdin, because a cancelled release must not keep publishing.
  - Uncaught errors and rejections render as any other failure, and
    output is drained before exit however slow the reader is.
  - Configuration writes take a lock, so concurrent writers keep each
    other's keys, and fail with a tagged ConfigError.
  - Malformed flags, prototype-named options and colliding option names
    are rejected instead of misread or crashing.
  - Documents and results carry no terminal codes, and exit codes outside
    0-255 become 1.
  
  The entry modules no longer await main, so a command that can never
  finish exits 1 instead of holding the process open.
  
  BREAKING CHANGE: Ctrl-C and SIGTERM during a spinner now end the
  process; Esc no longer aborts. An exit code from run that is not an
  integer from 0 to 255 fails with exit 1. Unknown or malformed flags that
  used to be accepted are usage errors (exit 2). Config writes create
  <path>.lock beside the file while saving and fail with a ConfigError.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra` · `@r5n/ariadne` · `@r5n/tools`

<details>
<summary>Commits (2)</summary>

- [`e294a7a`](https://github.com/r5n-labs/clis/commit/e294a7a) feat(hydra): give read-only checks JSON output (#83)
  <details>
  <summary>Details</summary>

  driver list, driver check, guard check, image list, prune, host-budget
  check and toolchain verify exited with a usage error when asked for
  --json, so agents had to parse their text. Each now writes one document
  and keeps its text output and exit codes.
  
  image list reads the home only, so it no longer refuses to run in a
  directory that holds another Hydra home.
  </details>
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

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/tools` · `@r5n/ariadne`

<details>
<summary>Commits (3)</summary>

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
- [`3123d3c`](https://github.com/r5n-labs/clis/commit/3123d3c) fix(ariadne): close the ways past the gates and keep the hooks small (#86)
  <details>
  <summary>Details</summary>

  The first independent audit of Ariadne found records that passed `ari
  verify` without the work, data loss and hooks that failed open.
  
  Gates and records:
  - freeze the gate configuration (`gatesHash`) at start and amend, and tie
    an approval to the working tree that the person approved (`treeHash`)
  - re-check pack, contract and evidence integrity in `ari verify`
  - treat exit 126 and 127 as a check that did not run
  - run checks without inherited git repository variables
  - count skip-worktree and assume-unchanged edits, moved submodules and
    files behind symlinked directories
  - lock records against concurrent writers, and clean up base worktrees,
    process groups and temporary indexes on failure and on signals
  
  Memory:
  - read journals as streams, keep concurrent notes, and never exceed the
    context budget
  
  Hooks:
  - replace about 4,500 lines of shell analysis with about 430 lines: deny
    approvals, skipped hooks and plain literal writes, ask about a
    suspicious mention of a protected path, and allow the rest. The gates,
    git hooks and CI decide, as the design says
  - fail closed for edits and commands when ari cannot answer, and set
    Claude Code's `onFailure: "block"`
  - find the project from each path, so a nested repository does not switch
    enforcement off
  - keep comments in settings files and restore them byte for byte on
    uninstall, also after a later change
  
  The bundle budget grows to 215 KB, at 21 ms startup and 27 MB peak RSS.
  Tasks started with an earlier checkout need one `ari amend`, and approved
  stages need a new approval.
  </details>

</details>

### 🪨 Tests
**Packages:** `@r5n/argus` · `@r5n/ariadne` · `@r5n/atlas` · `@r5n/cli-core` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`d6f3895`](https://github.com/r5n-labs/clis/commit/d6f3895) test: remove duplicate tests and split AGENTS.md (#87)
  <details>
  <summary>Details</summary>

  * test(sisyphus): consolidate duplicate tests and drop the test-only comparator
  
  The suite tested compareBumps, an export no module imported, and replayed
  contracts that other tests already own: the version guards, the pinned
  newVersion, the nonEmpty helper, all-private stones and commit hashes.
  
  The guards for --bump and --all are now one table across interactive and
  non-interactive runs. The bump order is one table over adjacent pairs.
  Lost coverage found by mutation testing is restored: the order of the
  --all check, missing messages, and a tagged non-patch version.
  
  * test(atlas): consolidate duplicate CLI tests into table cases
  
  Several tests repeated the contract of a stronger test at the CLI
  boundary, each spawning a process. They are now rows of the tables that
  own the contract. Profile and dotenv cases that only differed in input
  became one table each.
  
  * docs: split AGENTS.md into a short root guide and per-directory guides
  
  The root guide had reached 194 lines and 20.8 KB, about half of it
  package internals that most changes never need. Agents load it in every
  session, and Claude Code advises staying under 200 lines while Codex
  truncates the combined guides at 32 KiB.
  
  Each package and .github now holds its own guide, which agents load when
  they work there. The root guide keeps what every change needs, points to
  the others and sets its own 150-line limit.
  
  * test(argus): drop tests that a stronger boundary test already proves
  
  Seven tests repeated contracts that other tests own, some by spawning a
  CLI or writing a 256 MiB sparse file. Each deletion was checked by
  mutating the code: every mutant a deleted test could catch still fails a
  remaining one. The rows that only guarded a command moved to the strict
  parser boundary table.
  
  * test(hydra): move demand and cleanup tests to their owners
  
  missingSlots existed only for tests, which repeated a loop that the
  serve and host-capacity tests already drive through the real owner. The
  cleanup helpers' tests did the same for performCleanup, so they now run
  through it: log pruning, shared versions and an empty install.
  
  * test(core,ariadne): run the memory tests against the shipped CLI
  
  The memory tests spawned a test-only CLI that held only the memory
  commands, so they could not notice a command missing from `src/cli.ts`.
  They now spawn the shipped entry with an isolated home.
  
  Also drop tests that a stronger boundary test already proves: the
  unknown-option replay in Ariadne, the private stage instruction helper
  and the positional validation messages in core. Mutating each contract
  still fails the remaining tests.
  
  * docs: record the round 3 and 4 invariants in the package guides
  </details>

</details>

## 2026-11-30 - @r5n/argus@0.3.6, @r5n/atlas@0.6.6, @r5n/cli-core@0.6.1, @r5n/hydra@1.0.0, @r5n/sisyphus@0.13.3

**Packages**
- 📦 `@r5n/argus` 0.3.5 → 0.3.6
- 📦 `@r5n/atlas` 0.6.5 → 0.6.6
- 🐛 `@r5n/cli-core` 0.6.0 → 0.6.1
- 🚨 `@r5n/hydra` 0.13.0 → 1.0.0
- 📦 `@r5n/sisyphus` 0.13.2 → 0.13.3

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`2e82c8b`](https://github.com/r5n-labs/clis/commit/2e82c8b) feat(hydra): runner scale set client
  <details>
  <summary>Details</summary>

  Pools are to take demand the way Actions Runner Controller does: from a
  runner scale set, which GitHub fills with the jobs its labels and runner
  group admit, so no repository has to be polled and no runner has to
  wait idle. Hydra had no client for that API.
  
  src/github/scaleset is a TypeScript port of the calls and the listener
  contract of the MIT-licensed actions/scaleset Go client at v0.5.0:
  
  - exchange a registration token, minted with the App or gh credentials,
    for an Actions service URL and admin token through RemoteAuth, and
    exchange again a minute before the admin token expires;
  - get a runner group by name, and get, create, list and delete scale
    sets in it; a scale set is created with its full label set and runner
    updates disabled, and a label change is reported rather than patched;
  - open, refresh and close the one message session a scale set allows,
    long-poll its queue with the advertised capacity, acknowledge
    messages, acquire jobs and generate just-in-time runner
    configurations;
  - read, find by name and remove runner registrations, reporting a
    runner that still runs a job as busy;
  - run the listener loop: the session statistics first, then every poll,
    with a message acknowledged only after its handler succeeds.
  
  Its own fetch layer never follows a redirect, bounds each poll attempt
  at two minutes, retries reads and rate limits but never a create, and
  keeps every token out of its errors. It refuses an Actions service or
  message queue URL that is not https on *.actions.githubusercontent.com,
  or on the configured API host, before it sends a token there. A
  just-in-time configuration is held behind a value that prints as
  [redacted].
  
  THIRD_PARTY_NOTICES.md carries the upstream licence and ships in the
  package. The tests run against a fake scale set service only: long-poll
  holds, queue token refresh, session conflicts, redelivery of messages
  that were not acknowledged, 50-job bodies with authoritative
  statistics, cancelled reassignments and refused service hosts.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`cc87ace`](https://github.com/r5n-labs/clis/commit/cc87ace) feat(hydra): Linux slots with Apple container on macOS
  <details>
  <summary>Details</summary>

  Pools on a Mac need a driver that runs every Linux job in a guest made
  for it and destroys the guest afterwards, without giving the job any way
  back to the host. Apple container gives each container its own VM, but
  its networks share bridges when they are created and deleted under churn,
  and its commands can block indefinitely, so the driver must keep its
  networks and bound every call.
  
  The apple-container driver creates each guest from the Linux runner
  image pinned by digest, named with the fleet's prefix and labelled with
  its fleet, pool and whether it holds secrets. Guests run with every
  capability dropped except SETGID and SETUID, which init needs to switch
  to the runner's user; Docker pools get a fixed list instead, and only
  pools that ask for other architectures get Rosetta. Every argument list
  passes the shared guard, so no call carries a host share, nested
  virtualisation or the runner configuration, and after create the driver
  reads the guest's configuration back and deletes any guest that mounts,
  publishes or forwards anything.
  
  Each guest takes a network from a persistent per-fleet pool: the fleet's
  private range split into named subnets that the driver creates once,
  never with --internal, and never deletes. A network that any container
  is attached to is never reused, and mismatched, overlapping or unplanned
  networks are reported and left alone.
  
  The driver starts the guest, waits for its init, hands the configuration
  over standard input through accept and waits for the runner, reads state
  from the container list and the guest's process names, reads console
  logs only from pools without secrets, and stops and deletes the guest on
  destroy. Every container call has a hard time limit and kills only its
  own process; three time-outs in a row stop new guests until a host check
  finds the tool answering. The host check requires the pinned version of
  the command and of its services.
  
  The process runner of the image build moves to a shared module that also
  feeds standard input and bounds the wait for a killed process. The tests
  drive the driver and hydra driver check against a fake container tool.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`d702a3f`](https://github.com/r5n-labs/clis/commit/d702a3f) feat(hydra): slot driver interface and host checks
  <details>
  <summary>Details</summary>

  Pools are to run every job in a guest created for that job and
  destroyed afterwards, with whatever isolation the host offers: Apple
  container or Tart VMs on macOS, Firecracker microVMs or rootless Podman
  with gVisor on Linux, or a dedicated host user for macOS jobs that hold
  no secrets. The supervisor, the scheduler and reconcile need one
  contract for all of them, and one place that decides which driver a
  pool may use.
  
  The driver interface covers capabilities, the host check, the capacity
  left, create, start, the just-in-time hand-over over stdin, runner
  diagnostics, state, destroy, verify-gone, list and health. One catalogue
  holds each driver's capabilities (guest systems, isolation boundary,
  Docker, other architectures, desktop session, network filter, whether it
  may serve secret-bearing pools) and its platform needs.
  
  auto takes the first driver, in a fixed order per host and guest system,
  that runs on this host and meets the pool's needs; it never takes the
  native driver. A named driver on the wrong host system, or without what
  the pool needs, is refused. podman-gvisor serves a secret-bearing pool
  only when weaker isolation is allowed, and native never does. The host
  check reads the system, architecture, macOS version, /dev/kvm access and
  cgroup v2 first, and runs a driver's own checks only on a host that
  meets them. A driver whose check fails is unavailable; nothing falls back
  to another driver.
  
  Every driver argument list passes one guard that refuses host shares,
  suspend options, --virtualization and any argument holding the
  just-in-time configuration. That configuration is wrapped so that it
  never prints, serialises or lands in an error message. Every destroy
  passes one guard too: the slot must be the driver's own, carry the fleet
  prefix, not be protected and be recorded.
  
  hydra driver list shows each driver, whether this host meets its needs,
  whether this version includes it and what auto picks here. hydra driver
  check prints each finding with its fix and exits with code 1 while a
  checked driver is unavailable. Neither reads config.json. No driver is
  built in yet, so check reports each as not included until the drivers
  land. An in-memory driver backs the tests.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`be9b5b5`](https://github.com/r5n-labs/clis/commit/be9b5b5) feat(hydra): pf anchor for container networks on macOS
  <details>
  <summary>Details</summary>

  Apple container gives every Linux guest its own VM, but the guest's
  network still reaches the host's own addresses, the LAN, other guest
  networks and link-local services such as cloud metadata. On macOS 27
  every container command can also hang while no process holds a pf
  enable reference. The host daemon is the one root process Hydra has, so
  it now owns both.
  
  hydra host serve renders an anchor, com.apple/hydra, under the
  anchor "com.apple/*" point that the system's pf.conf already evaluates,
  so pf.conf and the main ruleset are never edited. Its IPv4 rules match
  only packets from the fleets' guest ranges: they drop traffic to the
  host's own addresses and to private, shared, loopback, link-local,
  multicast and reserved ranges, pass TCP, UDP and ICMP to everything else,
  and drop all IPv6 that arrives on a bridge whose address lies in a guest
  range.
  
  At start the daemon takes a pf enable reference with pfctl -E, records
  its token in a private file and releases the token an earlier run
  recorded only once it holds the new one; it never releases its own, so
  pf stays enabled for the guests it protects. It loads the anchor from a
  private file and reads it back. Every 60 seconds it checks again: it
  takes a new reference when pf was disabled, reloads an anchor changed
  outside the daemon and records what changed, re-renders when a guest
  bridge or a host address appears, and reports a missing anchor point
  instead of fixing it. Every pfctl call has a hard time limit. While the
  anchor does not hold, the daemon admits no new linux guest.
  
  The host budget gains each fleet's guestRange, required for fleets that
  may lease linux guests, inside the private IPv4 blocks and never
  overlapping another fleet's. The fleet sockets gain net.status, hydra
  net print renders the anchor without root, and hydra net verify asks the
  daemon for a fresh check and exits with code 1 unless the anchor holds.
  
  The IPv4 helpers of the Apple container network pool move to src/net so
  the budget and the anchor share them. The tests run the daemon and the
  anchor against a fake pfctl.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`cb85eb2`](https://github.com/r5n-labs/clis/commit/cb85eb2) feat(hydra): Linux runner image for container drivers
  <details>
  <summary>Details</summary>

  Container drivers are to start every Linux job in a fresh guest made
  from one image, hand that guest a just-in-time runner configuration and
  destroy it after the job. They need an image whose inputs are pinned, and
  guest files that keep the configuration off every command line and log
  and never run the job as root.
  
  hydra image build linux renders a Containerfile and the guest files into
  a private temporary directory, builds them with container on macOS or
  podman on Linux under a time limit, reads the image's digest and records
  it, with the tag, architecture, variant and runner version, in a 0600
  file under images/ in the home. --docker adds Docker Engine, containerd
  and buildx; --arch, --builder and --dry-run choose the architecture, the
  tool and a print-only run.
  
  The image starts from ubuntu:24.04 pinned by digest. The runner, Bun and
  the Node.js LTS lines come from fixed HTTPS URLs checked against recorded
  SHA-256 sums, Node.js into the tool cache setup-node reads, and Docker's
  packages at pinned versions from its signed apt repository behind a
  checksummed key. There is no sudo and no service manager.
  
  Under /opt/hydra-guest, root-owned and read-only:
  
  - init, the guest's first process, starts dockerd in the Docker variant,
    reports ready, waits for the configuration, deletes it and runs
    Runner.Listener as uid 1001 through setpriv without inheritable
    capabilities or new privileges, with the configuration only in its
    environment, then exits with the runner's code;
  - accept reads exactly one line of base64 from standard input into a
    0600 file on the RAM disk and refuses a second one;
  - ready reports whether init is waiting;
  - canary.sh, the job-started hook, fails a job on a guest that kept the
    configuration, already started a job, has a non-empty workspace or a
    home that differs from the image's.
  
  The tests run the guest scripts with command shims that record every
  argument and check that the configuration never reaches one, and run the
  command against fake container and podman tools.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`55c7f99`](https://github.com/r5n-labs/clis/commit/55c7f99) feat(hydra): host daemon with leases and admission
  <details>
  <summary>Details</summary>

  Pools are to start a fresh guest for every job and keep none waiting,
  so several fleets on one host can ask for more guests than its memory,
  CPUs and disk hold. Something with a view of the whole host has to
  decide which guest starts, and that decision must survive restarts
  without letting more guests in than the host can carry.
  
  hydra host serve is that service. It reads a root-owned host budget
  file: the memory guests may commit, the vCPU each core may carry, the
  free memory to keep, the load and disk thresholds, the host's macOS VM
  cap, and per fleet its account, weight, highest priority and a ceiling
  per guest class (linux, macos-vm, native). It opens one socket per
  fleet, owned by the fleet's account with mode 0600, so the socket is
  the fleet's identity, and answers JSON lines: lease, release, report
  and status.
  
  A lease is refused at once when the fleet may not lease its class or
  one guest needs more than the whole budget. Otherwise it waits until
  the fleet is below its ceiling, the VM cap holds, committed memory and
  vCPU fit, the kernel reports normal memory pressure, free and inactive
  memory covers it after the reserve and recent grants, the load average
  is low enough and the disk state allows its class; low disk stops new
  macOS VMs and halves the budget for the rest, critical disk stops all.
  Waiting requests go by priority, then by weighted fair share between
  fleets, then in arrival order. A request held by shared resources holds
  back the ones behind it, so large and high-priority guests are not
  starved; one held only by its own ceiling does not. Nothing is
  pre-empted.
  
  Every grant and release is written to a private lease file before it
  is answered. After a restart the daemon reloads it, adopts slots a
  fleet reports without a lease, names leases the report leaves out and
  ends them only when the fleet releases them, and refuses to start from
  a torn file or one naming a fleet the budget lost.
  
  hydra host status shows a fleet its leases, its waiting requests and
  what each waits for, the budget and the live state, with other fleets
  only as totals. hydra host-budget print and check show and validate
  the budget, and check that the home's pools fit their fleet's share.
  The live readings come from sysctl, vm_stat and statfs on macOS.
  Tests use an in-memory live source, tool shims and temporary sockets.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`590b96f`](https://github.com/r5n-labs/clis/commit/590b96f) feat(hydra): demand sources for pools
  <details>
  <summary>Details</summary>

  Pools start a fresh guest for each job and keep none waiting, so they
  need to learn how many jobs wait for them without a guest to ask. Elastic
  pools should let GitHub route jobs to them through a runner scale set, as
  the Actions Runner Controller does; pools of fixed slots that share
  capacity by priority must keep seeing queued jobs while every slot is
  busy, which a scale set advertising no capacity cannot show.
  
  A demand source says how many slots a pool wants and mints one
  just-in-time runner per slot. The scale set source opens one message
  session, long-polls it with the pool's capacity, acquires the jobs it is
  offered and wants the assigned job count capped by that capacity. It
  acknowledges a message only after handling it, backs off every 30
  seconds while another session holds the scale set and alerts after five
  minutes, closes the session on stop, and degrades and alerts on a
  message type it does not know. The poll source counts the queued jobs a
  pool's labels match in the active runs of the repositories it is given
  and wants its busy slots plus those jobs, capped by its capacity; it
  mints through the REST API in the pool's runner group.
  
  Wanted slots are counted against the pool's live slots in the ledger,
  so a redelivered message never requests a slot twice. A mint that finds
  a runner of the slot's name, left by a crash between minting and
  recording it, removes it and mints again only when it belongs to the
  same scale set or carries the pool's labels and runs no job.
  
  Sources never create or delete scale sets. hydra pool add finds or
  creates a scale-set pool's scale set in its runner group, refuses one
  with other labels and records its id; hydra pool set switches the demand
  source or ceiling, and hydra pool remove deletes the scale set once the
  pool has no live slots.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`19ff700`](https://github.com/r5n-labs/clis/commit/19ff700) feat(hydra): v2 config with pools, drivers, demand sources and ceilings
  <details>
  <summary>Details</summary>

  Pools are to replace profiles: a pool runs every job it takes in a
  fresh guest made by a slot driver, takes its demand from a runner scale
  set or from polling queued jobs, and runs at most its ceiling of jobs
  at once. config.json had nowhere to describe one.
  
  config.json gains a fleet, whose id names the fleet's guests and scale
  sets, and named pools. A pool names its organisation or repository URL,
  its runner group (organisations only), its full label set, its guest
  system, a driver or auto, its demand source, a ceiling or none, and the
  CPUs, memory and disk of each guest. Optional settings say whether its
  jobs need Docker, other architectures or a desktop session, whether
  they hold secrets, whether weaker isolation is allowed, how long a job
  may run and the pool's priority.
  
  Every command checks both sections when it reads config.json, as it
  checks profiles. It refuses unknown settings, pools without a fleet,
  names that cannot build guest and runner names, and a named driver that
  lacks what the pool needs: its guest system, Docker at the level asked
  for, other architectures, a desktop session, or the isolation a
  secret-bearing pool needs. A macOS pool whose guests are VMs cannot
  exceed the two macOS VMs a host may run. auto is checked against every
  driver it could pick; which one it picks stays a decision per host.
  
  hydra migrate --dry-run prints the pools this home's 0.x profiles map
  to and writes nothing: the labels their runners registered with, the
  runner group they joined, auto with polled demand for macOS and scale
  set demand for Linux, the runner count as the ceiling within the VM
  limit, starting resources, and secret-bearing, because 0.x runners
  shared one host user. GitLab and Windows profiles are skipped with the
  reason.
  
  schema.json and the reference describe the new sections.
  </details>

</details>

### 🪨 CI
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`4929105`](https://github.com/r5n-labs/clis/commit/4929105) ci: watch upstream scale set client releases
  <details>
  <summary>Details</summary>

  Hydra's runner scale set client is a port of the actions/scaleset Go
  client, pinned to one tag in src/github/scaleset/upstream.ts and in
  THIRD_PARTY_NOTICES.md. The protocol behind it is a public preview and
  upstream is still at v0, so a new release can change calls the port
  mirrors; nothing told maintainers when one appeared.
  
  A weekly workflow, also run on demand, reads upstream's releases with
  GET requests only and compares the newest stable tag (drafts,
  prereleases and other tag shapes are ignored, versions compare
  numerically) with the pinned one. When it is newer, the workflow opens
  one issue labelled upstream that lists every newer release, links the
  comparison from the pinned tag and names the upstream files to re-diff
  before the pin moves. An open or closed issue that already tracks the
  tag stops a second one, and the label is created on first use. The job
  can read contents and write issues and nothing else.
  
  The script reuses Hydra's GitHub client, so retries, rate limits and
  token scrubbing behave as in the CLI, and it is not part of the
  published bundle. Its tests run the script against a fake GitHub API.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`71ceb6e`](https://github.com/r5n-labs/clis/commit/71ceb6e) feat(hydra): slot state machine and ledger
  <details>
  <summary>Details</summary>

  Pools are to start one guest per job, from nothing, and destroy it
  after the job. The supervisor that will run them needs one life cycle
  for every driver, and a record of each slot that survives a crash or a
  restart, so that it never forgets a guest, never mints a second runner
  for a slot it already holds and never destroys a guest it did not
  create.
  
  src/supervisor/slot-machine.ts is that life cycle, as a pure function
  from a slot's record and an event to its next record. A slot is
  requested, waits while the host has no room, is admitted with a lease,
  then prepares, registers its just-in-time runner, comes online, runs
  its job, finishes, and is destroyed and verified gone:
  
  - nothing exists on the host before preparing, so a drain withdraws
    such a slot; it destroys a preparing, registering or online slot, but
    never a busy or finishing one;
  - a failure or watchdog timeout from preparing to finishing, or a
    failed job-started check, records the fault and destroys the guest,
    and the slot ends quarantined instead of verified; a runner that does
    not come online in time and a start the host refuses for lack of
    resources are not faults;
  - a destroy or verification that fails ends the slot quarantined and
    undestroyed, holding its lease until a later destroy verifies the
    guest gone;
  - verified, withdrawn and quarantined are final;
  - runner events count only once the runner's id is recorded, so a
    registration can always be deleted by id;
  - every phase that can hang has a watchdog: ten minutes to prepare, two
    to come online, the pool's job limit (120 minutes by default) to run,
    five to finish and five to destroy.
  
  src/supervisor/ledger.ts appends each change as one JSON line to
  ledger/slots.jsonl in the home, flushes it to disk before it returns,
  and replays the file when opened. A change the life cycle refuses is
  never written, and every line is checked with banditypes both when it
  is written and when it is replayed. A last line cut short by a crash is
  dropped; any other bad line stops the replay with its line number. The
  ledger refuses values shaped like secrets (GitHub tokens, base64-encoded
  JSON such as a JSON web token or a just-in-time configuration, private
  keys, authorization headers, URLs with credentials, webhook URLs and
  long runs of letters and digits) and names the field, never the value.
  Its directory is 0700 and its file 0600; it refuses either when other
  users can write it or when it is a symbolic link, and refuses to append
  once another process has changed the file. destroyable() answers the
  destroy guard: only a slot recorded as destroying, or as quarantined
  and undestroyed, may be destroyed.
  
  The reference describes the phases and the ledger. No command starts
  slots yet, so nothing writes the ledger.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`aea4cbb`](https://github.com/r5n-labs/clis/commit/aea4cbb) feat(hydra): alert sinks for Discord and a fixed command, with rate limits
  <details>
  <summary>Details</summary>

  Pools run unattended, so a quarantined slot, a degraded pool or a guest
  that could not be destroyed has to reach a person. Hydra had no way to
  say anything outside its own output, and the service that runs pools
  must not start without somewhere to send such news.
  
  config.json gains an alerts section naming at least one sink:
  
  - discord posts through a webhook, or as a bot to a channel. The webhook
    URL or bot token lives in a file that must be a regular 0600 file
    owned by the user running Hydra; it is read for each message and never
    printed, logged or put in an error. Every message disables mentions
    and wraps the text in a code block, so no alert can ping anyone or
    render a link.
  - command runs a fixed argv without a shell, with the alert on standard
    input and only PATH and HOME in its environment, and stops it after
    30 seconds.
  
  Alerts use a fixed text format of at most 1,500 characters: reason
  code, fleet, pool, slot, a sanitised repository name, Hydra's detail,
  the repeat count and the time.
  
  A delivery queue keeps alerts in alerts/queue.json in the home until a
  sink takes them. It allows one message per pool and reason in 15
  minutes and counts repeats into the next one, sends at most 10 messages
  per sink in a 10-minute window and folds the rest into one digest when
  the window ends, retries failures with backoff up to 30 minutes, and
  folds a backlog of 100 into a digest rather than dropping anything. The
  Discord sink waits out X-RateLimit-Reset-After when a bucket is empty
  and retry_after on a 429, hands long waits back to the queue, and stops
  on 401, 403 or 404 until its settings or secret file change; the other
  sink hears about a stopped sink and about alerts that waited an hour.
  
  hydra alerts set discord or command checks and records a sink, and
  hydra alerts test sends a test alert to each sink and prints only the
  HTTP status and message id or the exit code; --burst n pushes n alerts
  through the limits and sends the held ones as one digest at once.
  hydra doctor lists the sinks, flags a secret file with the wrong mode,
  a stopped sink and alerts waiting over an hour, and fails for pools
  without a sink. HYDRA_DISCORD_API_URL replaces Discord's API root under
  the same rules as the GitHub one.
  
  The tests run the Discord sink and the CLI against a fake Discord on a
  loopback port and the command sink against shell scripts.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`7cf2d72`](https://github.com/r5n-labs/clis/commit/7cf2d72) feat(hydra): advertise capacity from host offers
  <details>
  <summary>Details</summary>

  A scale set is assigned as many jobs as the capacity its listener
  advertises, and a job assigned to a pool that cannot start a guest for it
  waits for a lease on the host, where it is cancelled and requeued if it
  waits too long. Scale-set pools must therefore take jobs only as fast as
  the host can start guests, and leave the rest in GitHub's queue.
  
  The host daemon gains an offer operation. A fleet lists its scale-set
  pools with their class, priority, resources, ceiling and assigned jobs;
  the daemon answers with each pool's offer, the leases of the pool's
  shape it could grant at once. It runs its own admission over the current
  leases and waiting requests followed by an endless queue of requests
  from every active pool, so priorities and weighted fair share between
  fleets split the headroom exactly as they would split real requests, and
  a request that waits for memory holds every offer at 0. A pool is active
  while jobs were assigned to it in the last 10 minutes and it requested a
  lease, gained assigned jobs or was first listed in the last 60 seconds,
  so an offer left unused goes back to the other pools. Every pool that
  could start one guest at once is offered at least one slot, overlapping
  the shares by at most one per pool, because a scale set that advertises
  no capacity is assigned no jobs at all. Offers stay within the pool's
  and the fleet's ceilings, reserve nothing, and appear in hydra host
  status.
  
  On the fleet side, createHostOffers asks for the offers every 10 seconds
  and on request, and gives each scale-set pool a capacity of its slots
  between requested and busy plus the current offer, within its ceiling.
  Slots requested since the last answer use up that answer's offer, so no
  offer is advertised twice. While the daemon does not answer every offer
  is 0, so running slots finish and no new job is taken, and the fleet
  alerts once after two minutes.
  
  Admission takes an optional refill so that the offer pass reuses it
  unchanged. The tests drive the split directly and through the daemon's
  sockets, and run a scale set demand source end to end against the daemon
  and a fake scale set service, which is assigned only the jobs the host
  can start.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`ad6efdd`](https://github.com/r5n-labs/clis/commit/ad6efdd) feat(hydra): serve pools from demand sources
  <details>
  <summary>Details</summary>

  Pools had demand sources, a slot ledger, a host daemon that grants
  leases and drivers that start guests, but nothing joined them, so no
  pool took a job.
  
  hydra serve runs one fleet's pools until SIGTERM. For each pool it
  resolves the driver, the newest recorded Linux image of the pool's
  variant and the recorded scale set, and starts the pool's demand source;
  a pool that lacks one of these is listed with the reason, alerts and
  takes no new jobs while the others are served. Each slot asks the host
  daemon for a lease, then the driver creates and starts the guest, Hydra
  mints the slot's just-in-time runner and hands it to the guest, follows
  the runner through one job, copies its log for pools without secrets,
  destroys the guest, verifies it gone, removes the registration and
  returns the lease. Every step is written to the ledger before Hydra acts
  on it.
  
  When demand drops, slots still waiting for a lease are withdrawn first;
  an online runner without a job is retired only after its registration
  is removed, as the actions runner controller does, so a runner that has
  just taken a job keeps it and no guest waits idle.
  
  A restart replays the ledger: a waiting slot asks again and gets the
  lease it already holds, a slot that was being prepared is destroyed, a
  slot whose runner was minted but not recorded mints again under its
  name, which removes the earlier registration of that name in the same
  scale set, and online and busy slots are adopted. Each connection to the
  host daemon reports the slots that hold leases, so a restarted daemon
  counts them again, and leases of ended slots are returned. Stopping
  leaves every guest running.
  
  Failures quarantine the slot; a guest that cannot be destroyed keeps its
  lease, alerts and is tried again every 15 minutes; three quarantines in
  a row degrade the pool; a driver whose health check fails takes no new
  guests. serve refuses to start without an alert sink.
  
  config.json's fleet gains networks, the private range the Apple
  container driver splits into guest networks, and dns for the guests.
  
  The integration tests run the supervisor against the fake driver, a fake
  scale set service and a real host daemon on temporary sockets: one guest
  per assigned job, a redelivered message, an idle runner retired, a
  restart that adopts a live slot, a crash between mint and record, an
  undestroyable guest and an unreachable host daemon.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`40a6eda`](https://github.com/r5n-labs/clis/commit/40a6eda) feat(hydra): pinned host toolchain and launchd services
  <details>
  <summary>Details</summary>

  The host daemon runs as root and each fleet's supervisor runs as its
  own account, so whatever binary they execute is only as trustworthy as
  the least trusted account that can change it. A toolchain taken from an
  admin's Homebrew, a PATH inherited from a login shell or a daemon that
  reads .env files from its working directory would let a job, or anyone
  with that admin account, run code as the fleet or as root. Nothing
  restarted the supervisors after a reboot either.
  
  hydra toolchain print lists the pinned artefacts to download: Bun,
  Apple container's signed installer package, Tart and softnet by SHA-256,
  and this version of Hydra from the npm registry by the sha512 integrity
  the registry publishes, which the operator passes with --integrity
  because no release can pin its own tarball. The published package needs
  nothing else: its build bundles every dependency, and a test keeps the
  manifest free of runtime dependencies. With --script it prints the
  install script for root. The script stops unless it runs as root on
  macOS on Apple silicon and the group and the parents of the prefix are
  sound, refuses a staged file that carries com.apple.quarantine, copies
  each file into a private directory and checks its digest there, accepts
  the container package only when Apple's container team signed it for
  distribution, installs everything under /opt/hydra owned by root and
  writable only by root, makes softnet setuid root for one group, and
  records the SHA-256 of every installed file. Hydra never runs it and
  never upgrades itself.
  
  The bin/hydra wrapper refuses root, reads the account's home from its
  directory entry, changes to / and runs the pinned Bun with
  --no-env-file and --no-install and a fixed environment.
  
  hydra toolchain verify, and doctor once a toolchain is installed, walk
  every recorded file and every directory above it, following links,
  and fail on a file whose checksum changed, a binary Hydra needs that is
  not recorded, anything owned by another user or writable by its group
  or others, softnet without mode 4750, or anything in /opt/hydra/bin or
  /usr/local/bin that leads somewhere another account can write. They
  also check Hydra's installed LaunchDaemons for an owner other than root,
  a writable mode and the quarantine attribute, which launchd on macOS 27
  refuses to load.
  
  hydra service print renders the LaunchDaemon for this fleet's hydra
  serve, with UserName and HOME from the directory entry rather than the
  caller's environment and only PATH, HOME, HYDRA_HOME and
  TART_NO_AUTO_PRUNE set, AbandonProcessGroup so guests outlive a restart;
  --host renders the root host daemon's, without UserName. Both use
  absolute paths under /opt/hydra, / as the working directory, KeepAlive
  and RunAtLoad. --script prints the root script that installs a reviewed
  property list only when it carries no quarantine attribute and matches
  the SHA-256 of what Hydra renders, then loads it.
  
  Tests check the pins, the scripts' shell syntax and early refusal when
  not run as root, the property lists through plutil, the walk against
  fixture trees, and the quarantine check with a real extended attribute.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`da91069`](https://github.com/r5n-labs/clis/commit/da91069) feat(hydra): reconcile scale sets and their runners
  <details>
  <summary>Details</summary>

  hydra serve removed a slot's runner registration once, right after it
  destroyed the guest. A registration GitHub still reported busy, one
  left by a crash between minting and recording, or one whose guest
  vanished stayed registered, and nothing noticed scale sets, guests or
  networks that carried the fleet's prefix without Hydra creating them.
  
  Every 5 minutes serve now lists the runners of each organisation or
  repository its pools use and deletes, by id, a registration whose slot
  has ended in the ledger. When the slot recorded no runner or another
  id, a scale-set pool first checks that the registration is in its own
  scale set. A registration named like one of a pool's slots that the
  ledger does not hold is deleted only when it is offline, idle and in
  the pool's own scale set on two rounds in a row; every other name is
  reported once and left alone.
  
  A registration GitHub reports busy, whether found by a round or handed
  over when a slot was destroyed, is retried every 30 seconds and raises
  registration-refused once after 15 minutes. An online slot whose runner
  two lookups by id at least 3 minutes apart find gone is retired through
  the existing drain, so a busy slot is never touched and a failed lookup
  changes nothing.
  
  Each round also lists the scale sets in the runner groups of the
  recorded scale sets, each driver's guests and the fleet's guest
  networks. An unrecorded scale set named for this host, a guest the
  ledger does not hold or whose slot has ended, and a network outside the
  fleet's range raise foreign-scale-set, foreign-guest or foreign-network
  once seen on two rounds in a row, mark every pool degraded and are left
  alone. Three failed rounds in a row raise reconcile-failed.
  
  The tests run the reconciler against a fake scale set service that
  also answers the REST runner list, the fake driver and a real ledger.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`ebe13e4`](https://github.com/r5n-labs/clis/commit/ebe13e4) feat(hydra): macOS VM slots with Tart and a two-VM cap
  <details>
  <summary>Details</summary>

  macOS jobs need a macOS guest, which Apple container cannot run, and
  jobs that hold signing material need a VM that dies with the job. Pools
  could name the tart driver, but this version of Hydra did not include it.
  
  The tart driver clones each guest from a promoted golden, sizes it with
  tart set and starts it detached with tart run behind softnet, whose block
  list covers private, shared, loopback, link-local, multicast and reserved
  IPv4 ranges and the host's own addresses. It waits for the guest's ready
  script, hands over the just-in-time configuration on stdin through
  tart exec -i, and reads the guest's state from the store, the tart run
  process it started and the runner's exit code in the guest. It lists
  guests from the store's vms directory rather than tart list, which leaks
  kernel APFS objects on recent macOS. Argument guards now also refuse
  softnet allow lists and bridged or host networks.
  
  At most two macOS VMs run per host. Beside the host daemon's cap, the
  driver refuses a third macOS guest from its own store and turns
  Virtualization.framework's VM limit error into a budget refusal, which
  the slot steps now record as budget-unavailable: the lease goes back
  and the slot ends verified instead of quarantined.
  
  hydra image build macos and tart-linux clone a digest-pinned base,
  refuse a macOS guest newer than the host, provision the runner and
  Hydra's guest files as root over stdin, and record a candidate with the
  SHA-256 of its disk and configuration. The secret-bearing variant mounts
  RAM disks at the runner's home and temporary directory, and its
  job-completed hook fails a job that leaves signing material elsewhere.
  hydra image promote re-checks the hashes and needs --approve with the
  disk hash for secret-bearing goldens, so they change only after their
  owner has looked; serve re-checks a secret-bearing golden at most an
  hour before cloning it. Linux guests use the same driver as a fallback.
  
  The tests run the driver and the golden build against a fake tart that
  keeps a real store directory.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`acdd0b9`](https://github.com/r5n-labs/clis/commit/acdd0b9) feat(hydra): guard runner groups and organisation policy
  <details>
  <summary>Details</summary>

  A pool's runner group decides which repositories' jobs reach its
  guests, and the fork pull request policy decides what those jobs carry.
  Both live on GitHub, where an organisation owner, or anything holding a
  credential that may edit runner groups, can open a group to more
  repositories, to public repositories or to other workflows, let fork
  pull requests run with secrets, or register a runner beside Hydra's.
  Nothing in Hydra noticed.
  
  hydra guard record reads, with GET requests only, each pool's runner
  group (its id, visibility, the repositories of a selected group, public
  repository access, workflow restriction and its workflows) or, for a
  repository pool, the repository's visibility; the fork pull request
  policy of the organisation or repository; and the runners there that
  the slot ledger does not hold, by the id it recorded at mint, which it
  accepts as they are. It writes
  them to ledger/guard.json (0600) and refuses a missing runner group or
  a secret-bearing pool open to public repositories.
  
  hydra guard check compares the same reads with the record and exits 1
  on any difference, on a runner neither minted nor accepted, on a
  secret-bearing pool open to public repositories and on a pool the
  record does not hold.
  
  hydra serve refuses to start without a record and runs the comparison
  before its pools take a job and every 5 minutes. A pool with a finding
  is drained: it takes no new jobs, a scale-set pool advertises no
  capacity, waiting slots are withdrawn and idle runners retired, and
  busy slots finish their jobs. Each new finding alerts once
  (guard-drift, or foreign-runner); the pool serves again once a check
  finds it as recorded. An unreadable record drains every pool, and so
  does serve until its first check has read GitHub; a later check that
  cannot read GitHub changes nothing, is retried after a minute and
  alerts after three rounds in a row (guard-failed). Findings name runners and repositories by id,
  so no text GitHub chose reaches an alert.
  
  The tests read a fake GitHub API: each change to a group and to the
  fork policy, foreign runners, the public-access rule, the record file's
  modes, the watch's alerts, failures and recovery, the supervisor
  draining a held pool, and both commands end to end.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`619c37c`](https://github.com/r5n-labs/clis/commit/619c37c) feat(hydra): disk thresholds and scoped clean-up
  <details>
  <summary>Details</summary>

  The host daemon already admits guests by the free space on the guests'
  volume, but nothing gave that space back: every rebuilt runner image
  stayed in the builder's store with its record, and every slot log stayed
  in the home, so a busy host drifted towards the low and critical states,
  where macOS VMs and then every guest stop starting.
  
  hydra serve now asks the host daemon for the disk state every minute.
  It prunes when it starts and once a day, at once when the state gets
  worse than normal and hourly while it stays there, and raises
  disk-pressure each time the state gets worse. While the daemon does not
  answer, the daily prune continues.
  
  A prune removes only what Hydra recorded. Runner images come from the
  records hydra image build wrote: a record must be a regular file owned
  by the user and writable by no one else, and its digest-pinned reference
  must name Hydra's runner image. Of each builder, architecture and
  variant the newest two are kept, and so is every image a running hydra
  serve starts guests from, which serve writes to serving.json in the
  home. A restart carries the earlier run's images over while its guests
  remain, and a stop removes the file only when no guest is left; when the
  file cannot be read, every image is kept. An image is deleted by its
  pinned reference with the tool that built it, and its record goes only
  after the tool succeeds, so an image the tool keeps is tried again next
  time. Each delete times out after two minutes, and a stopping serve
  finishes the item in hand and prunes no further. Slot logs go when they
  are this fleet's, regular files in a directory only the user can write,
  and older than 14 days. Nothing is followed through a link.
  
  hydra prune lists what a prune would remove and why each image is kept;
  with --yes it removes them and exits with code 1 when any item stays.
  
  The tests plan and apply prunes against temporary homes and tool shims,
  drive the disk watch with a fake clock through each state, read the
  state through a real host daemon on a temporary socket, and run the
  command end to end.
  </details>

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`0cde44d`](https://github.com/r5n-labs/clis/commit/0cde44d) feat(hydra): share macOS VMs by priority with polled demand
  <details>
  <summary>Details</summary>

  Pools whose fixed slots share the host's macOS VMs take demand by
  polling queued jobs, because a scale set that advertises no capacity
  sees none. Until now hydra serve polled only repository pools, so an
  organisation pool could not use polled demand at all, every poll read
  its lists afresh against the rate limit, and two pools whose labels
  both matched a job each started a VM for it.
  
  An organisation pool now polls the repositories its runner group
  admits: the selected ones, the organisation's private ones, or all of
  its repositories, by the group's visibility, without archived
  repositories and without public ones unless the group allows them. The
  group and its repositories are read again every 5 minutes, and a group
  that is missing or admits repositories in a way Hydra does not know
  fails only its own pool.
  
  Listings are conditional: the client repeats each page's entity tag in
  If-None-Match and reuses the page on a 304, which GitHub does not count
  against the primary rate limit. Entity tags are kept per URL in a
  bounded cache, and a malformed one is never stored.
  
  All poll pools of a fleet share one reading, so each repository is read
  once a round, and each queued job counts for one pool only: the
  highest-priority pool that matches it, admits its repository and takes
  new jobs with room below its ceiling, or the highest-priority match
  when none has room. Their slots wait for leases at the host daemon,
  which grants a freed VM to the waiting request with the highest
  priority, so a priority pool takes the next free VM even when another
  pool asked first. Nothing running is pre-empted.
  
  The tests run the client against conditional answers, the shared
  reading against a fake GitHub API, and two macOS pools against a real
  host daemon on temporary sockets, where a VM freed while both pools
  wait goes to the priority pool.
  </details>

</details>

### 🪨 Documentation
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`1b602b5`](https://github.com/r5n-labs/clis/commit/1b602b5) docs(hydra): drivers, demand sources, admission and isolation model
  <details>
  <summary>Details</summary>

  The reference documents every pool command and setting, but nothing
  explained how the parts fit together: what a driver guarantees beyond
  its capability flags, why some pools take demand from a scale set and
  others poll, how the host daemon decides what starts, or what keeps
  jobs apart and what does not. Nor did anything show an operator how to
  move a 0.x fleet onto pools without cutting off a job.
  
  How pools work follows a job from GitHub's queue to its verified
  destruction, compares the kernel, network, file and service boundaries
  of the two included drivers and lists the three that this version only
  describes, sets the two demand sources side by side and explains why
  pools that share macOS VMs poll, walks through leases, priorities, fair
  share and offers, and lists each isolation boundary with what holds it
  and what the model does not cover. It ends with an example layout for
  one Mac host.
  
  Migrating from profiles covers the review of what hydra migrate
  prints, the root-owned toolchain, the fleet and its scale sets, the
  host budget and daemon, images, alerts and the guard, serving the
  pools, and retiring the old runners with hydra legacy once the pools
  take their jobs.
  
  The README now leads with pools and keeps the profile commands under
  their own heading. A test checks that every relative link, anchor and
  repository link in the README and the docs resolves to a file and a
  heading that exist, reading anchors the way GitHub renders them.
  </details>

</details>

### 🪨 Breaking changes
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`2730435`](https://github.com/r5n-labs/clis/commit/2730435) feat(hydra)!: make pools the default model
  <details>
  <summary>Details</summary>

  Pools now carry a fleet: a fresh guest for every job, demand from a
  runner scale set or from polled queued jobs, and admission by the host
  daemon. The 0.x profile commands still sat at the top level beside
  them, so hydra start and hydra status read as the way to use Hydra, and
  a home with pools but no profiles failed hydra doctor.
  
  The profile commands now live under hydra legacy, beside the steps that
  retire a 0.x fleet: init, create, start, status, reconcile, logs,
  cleanup, update, remove and profile keep their names there. The 0.x
  stop becomes hydra legacy halt, because hydra legacy stop is already
  the retirement step that stops only drained runners once they are idle;
  one name that either waits for a job or cuts it off would be a trap.
  Each profile command warns that profiles are deprecated and links the
  migration guide. An old top-level name, or help for one, exits with
  code 1 and names the new command before Hydra reads config.json, so a
  script that still calls it fails loudly instead of doing something
  else.
  
  hydra doctor passes a home with pools and no profiles, and points a
  home with neither at hydra pool add. Help and the interactive menu list
  the pool commands first, and the startup check that decides which
  commands may run beside another home reads three-word commands such as
  legacy profile list. The README, the reference, the migration guide
  and the JSON schema follow; the schema no longer requires a profiles
  section, which the loader never did.
  
  BREAKING CHANGE: the 0.x commands moved under hydra legacy, and hydra
  stop is now hydra legacy halt.
  </details>

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/cli-core` · `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`94bb142`](https://github.com/r5n-labs/clis/commit/94bb142) fix(core): show a subcommand's help for a help flag before the command
  <details>
  <summary>Details</summary>

  cli-core read a help flag placed before the command as a global flag
  and dropped it once the command had arguments, so the router ran the
  subcommand instead of printing its help. Hydra 1.0 moves every 0.x
  command one level down under hydra legacy, so hydra --help legacy halt
  now reached that path: it stopped the default profile's runners at once
  and cut off any running job, where hydra --help stop used to print help.
  
  The router now receives the help flag after the command path and before
  any --, so the deepest command it names prints its help and nothing
  runs. Hydra's request classification follows: a help flag anywhere
  before -- is a help request, which skips the home guard and the strict
  config check as a help flag after the command already did. The
  reference no longer warns that such a command line runs the command.
  </details>

</details>

## 2026-11-29 - @r5n/argus@0.3.5, @r5n/atlas@0.6.5, @r5n/cli-core@0.6.0, @r5n/hydra@0.13.0, @r5n/sisyphus@0.13.2

**Packages**
- 📦 `@r5n/argus` 0.3.4 → 0.3.5
- 📦 `@r5n/atlas` 0.6.4 → 0.6.5
- ✨ `@r5n/cli-core` 0.5.1 → 0.6.0
- ✨ `@r5n/hydra` 0.12.0 → 0.13.0
- 📦 `@r5n/sisyphus` 0.13.1 → 0.13.2

### 🪨 Features
**Packages:** `@r5n/cli-core` · `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/cli-core` · `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (2)</summary>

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

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/cli-core` · `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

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

</details>

## 2026-10-31 - @r5n/hydra@0.12.0

**Packages**
- ✨ `@r5n/hydra` 0.11.3 → 0.12.0

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (3)</summary>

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

</details>

## 2026-10-05 - @r5n/argus@0.3.4, @r5n/atlas@0.6.4, @r5n/cli-core@0.5.1, @r5n/hydra@0.11.3, @r5n/sisyphus@0.13.1, @r5n/tools@0.3.1

**Packages**
- 🐛 `@r5n/argus` 0.3.3 → 0.3.4
- 🐛 `@r5n/atlas` 0.6.3 → 0.6.4
- 🐛 `@r5n/cli-core` 0.5.0 → 0.5.1
- 🐛 `@r5n/hydra` 0.11.2 → 0.11.3
- 🐛 `@r5n/sisyphus` 0.13.0 → 0.13.1
- 🐛 `@r5n/tools` 0.3.0 → 0.3.1

### 🪨 Bug fixes
**Packages:** `@r5n/sisyphus` · `@r5n/atlas`

<details>
<summary>Commits (4)</summary>

- [`618898c`](https://github.com/r5n-labs/clis/commit/618898c) fix(sisyphus): republish a started npm upload the registry does not list
  <details>
  <summary>Details</summary>

  Resume stopped whenever an interrupted npm publication was not on the
  registry, so a release that npm rejected, for example before trusted
  publishing was configured, could only be finished by hand or replaced with a
  new version. When the registry answers E404, re-check the durable tarball
  against the ledger integrity and publish it again through the normal publish
  path; npm never replaces a published version, so this cannot create a second
  artefact. An upload npm already accepted but does not list yet, or a registry
  that cannot be read, still stops the resume with a specific message.
  </details>
- [`1ebb6e9`](https://github.com/r5n-labs/clis/commit/1ebb6e9) fix(atlas): resolve the home directory when it is used
  <details>
  <summary>Details</summary>

  Bun caches os.homedir() at startup, so Atlas ignored a HOME changed later in
  the process and its in-process tests read the developer's real global config.
  Resolve HOME at call time like Node's homedir, and give every Atlas command
  test, in process or spawned, its own temporary home.
  </details>
- [`b197af7`](https://github.com/r5n-labs/clis/commit/b197af7) fix(sisyphus): keep the release ledger across workflow re-runs
  <details>
  <summary>Details</summary>

  Shipped release workflows lost the ledger whenever a re-run landed on a fresh
  runner, so recovery could never resume. Restore the ledger from a cache keyed
  by the workflow run and save it whenever a release left state behind, reset
  stale runner state first, and use a per-commit GitLab cache with a clone
  strategy.
  </details>
- [`48f3dd2`](https://github.com/r5n-labs/clis/commit/48f3dd2) fix(sisyphus): resume releases from a fresh checkout of the base commit
  <details>
  <summary>Details</summary>

  A re-run of a failed release job checks out the base commit on a new runner,
  but resume required HEAD to be the release commit and stopped. When HEAD is
  exactly the recorded base, the release commit exists locally, tracked files
  are clean and the commit passes the existing tree validation, check it out
  before validating so the release can continue.
  </details>

</details>

### 🪨 Refactoring
**Packages:** `@r5n/sisyphus` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/tools`

<details>
<summary>Commits (9)</summary>

- [`97b3fb2`](https://github.com/r5n-labs/clis/commit/97b3fb2) refactor(sisyphus): stop exporting module-internal release helpers
  <details>
  <summary>Details</summary>

  These helpers are only used inside their own modules.
  </details>
- [`9c9c22a`](https://github.com/r5n-labs/clis/commit/9c9c22a) refactor(atlas): validate options with the core helper
  <details>
  <summary>Details</summary>

  Atlas reimplemented validateKnownArgs from @r5n/cli-core. Use the shared helper
  so unknown options are reported the same way as in the other CLIs.
  </details>
- [`a686948`](https://github.com/r5n-labs/clis/commit/a686948) refactor(hydra): drop unused provider barrel re-exports
  <details>
  <summary>Details</summary>

  Remove barrel entries that nothing imports through the barrel and stop
  exporting two constants used only inside cleanup.
  </details>
- [`3d3620d`](https://github.com/r5n-labs/clis/commit/3d3620d) refactor(sisyphus): drop the ledger id seam and test provider releases via resume
  <details>
  <summary>Details</summary>

  Release ledgers accepted a caller-supplied id that only tests used. Derive the
  id from the ledger content alone and make the race tests differ by real input.
  Exercise the provider release through ReleaseOrchestrator.resume with gh and
  ssh shims instead of injecting private orchestrator fields.
  </details>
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
- [`6c9b399`](https://github.com/r5n-labs/clis/commit/6c9b399) refactor(atlas): test config discovery and blank options at the boundary
  <details>
  <summary>Details</summary>

  Test discovery through loadAtlasConfig so discoverAtlasConfig no longer needs
  an export, delete a test that only exercised a local helper, and move the
  blank --cwd and --profile CLI cases into the validation table with their
  messages, since the old exit-code check passed for an unrelated reason.
  </details>
- [`952d555`](https://github.com/r5n-labs/clis/commit/952d555) refactor(hydra): test log cleanup through its boundaries
  <details>
  <summary>Details</summary>

  Remove exports and barrel entries that only tests used, cover log
  classification through discoverLogFiles, and replace the cutoff formula test
  with a performCleanup case proving that olderThanDays counts whole days.
  </details>
- [`d8b622e`](https://github.com/r5n-labs/clis/commit/d8b622e) refactor(sisyphus): drop test-only release exports and tighten release tests
  <details>
  <summary>Details</summary>

  Test npm dist-tags through getNpmTag instead of a re-exported predicate,
  import the build-output matcher from its module, and pin the report schema
  version as a literal. Make the visibility default case use the real default,
  reject invalid timeouts before releasing, and cover resume with a real ledger.
  Replace resume push tests that could not detect a re-push with reconcile
  cases guarded by a rejecting pre-push hook, and share the fake registry
  environment so no test reads the developer's npm config or the public
  registry.
  </details>
- [`63d6583`](https://github.com/r5n-labs/clis/commit/63d6583) refactor(sisyphus): drop dead domain helpers and duplicated tests
  <details>
  <summary>Details</summary>

  isBumpType, Stone.withTag, withDescription, withCommits and the
  Commit.isConventional getter had no production callers and survived only
  through their tests. Remove them with the tests, drop Package and helper
  cases that replay VersionCalculator and ChangesetParser, move unique cases to
  their owners, and make the affectsPackage test exercise affectsPackage.
  </details>

</details>

### 🪨 Tests
**Packages:** `@r5n/cli-core` · `@r5n/tools` · `@r5n/argus` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (9)</summary>

- [`1bbfb92`](https://github.com/r5n-labs/clis/commit/1bbfb92) test(core): cover the repeated-flag fallback in number conversion
  <details>
  <summary>Details</summary>

  Tokens such as -=n bypass the occurrence check, so convertNumbers still has to
  reject repeated values; pin that path so it is not removed as dead code.
  </details>
- [`e671f21`](https://github.com/r5n-labs/clis/commit/e671f21) test(tools): drop an ignored-input case covered by stronger tests
  <details>
  <summary>Details</summary>

  The removed case cannot fail without the build-output or submodule cases
  failing as well.
  </details>
- [`a640f68`](https://github.com/r5n-labs/clis/commit/a640f68) test(argus): keep gettext cases with the gettext parser tests
  <details>
  <summary>Details</summary>

  Move the gettext context, plural and source location cases out of the GDScript
  tests and drop a row that duplicated the trailing garbage case.
  </details>
- [`57654d4`](https://github.com/r5n-labs/clis/commit/57654d4) test(hydra): fold cleanup option checks into the mutating options table
  <details>
  <summary>Details</summary>

  Every row now asserts its exit code and output and that a _work marker
  survives, including the dry-run cleanup that previously had its own file.
  </details>
- [`80d2fe9`](https://github.com/r5n-labs/clis/commit/80d2fe9) test(sisyphus): drive prompt tests through execute and cover publish-only visibility
  <details>
  <summary>Details</summary>

  Replace private method overrides in the version and init tests with mocked
  prompts at the command boundary, keep the init ordering regression, name the
  root attribution test after its intended behaviour, fold the 0.0.x range rows
  into the caret table, and cover the registry visibility check on publish-only
  releases.
  </details>
- [`2b030fb`](https://github.com/r5n-labs/clis/commit/2b030fb) test(sisyphus): run the provider release resume through a CLI subprocess
  <details>
  <summary>Details</summary>

  Bun 1.3.14 resolves Bun.$ commands from the PATH it started with, so the gh
  shim prepended to process.env.PATH was ignored on CI and the test reached the
  real gh with the runner's credentials. Run sis roll --resume in a subprocess
  that receives the shim PATH and an isolated Git config at spawn time, as the
  other provider tests do, and document the pitfall.
  </details>
- [`3c2099d`](https://github.com/r5n-labs/clis/commit/3c2099d) test(sisyphus): isolate global git config in the GitHub remote helper
  <details>
  <summary>Details</summary>

  The provider release test records a github.com destination, but a global
  url.insteadOf rule on the CI runner rewrote the push URL and failed the
  remote check. Point GIT_CONFIG_GLOBAL at an empty file and disable the
  system config while the routed remote is active, and restore PATH and the
  git environment through the helper.
  </details>
- [`f68e926`](https://github.com/r5n-labs/clis/commit/f68e926) test(argus): remove duplicated and circular review tests
  <details>
  <summary>Details</summary>

  Drop an HTML report test whose contracts belong to stronger viewer, render and
  snapshot tests, remove a fingerprint assertion computed by the helper under
  test, fold the comment preset upgrade into the config upgrade table with the
  missing naming row, and keep only the translation row that proves decoding.
  </details>
- [`cd85ce2`](https://github.com/r5n-labs/clis/commit/cd85ce2) test(core): remove duplicated CLI and parser tests
  <details>
  <summary>Details</summary>

  Drop a router test that repeats the non-terminal subprocess check, replace a
  negative assertion that could never fail with the real menu prompt, fold the
  older repeated-flag tests into the occurrence tables while keeping the Exit
  contract, and collapse deepMerge cases into one table.
  </details>

</details>

### 🪨 CI
**Packages:** `@r5n/tools`

<details>
<summary>Commits (1)</summary>

- [`9f3c0a6`](https://github.com/r5n-labs/clis/commit/9f3c0a6) ci: persist the release ledger across release re-runs
  <details>
  <summary>Details</summary>

  The self-hosted fleet runs a re-run on any runner instance, so the ledger of a
  failed release was missing and the job started a new release. Reset local
  release state, restore the run's cached ledger and save it after the roll so
  re-running failed jobs resumes the same release.
  </details>

</details>

### 🪨 Chores
**Packages:** `@r5n/atlas`

<details>
<summary>Commits (1)</summary>

- [`0d7e2ce`](https://github.com/r5n-labs/clis/commit/0d7e2ce) chore: align Bun pins with the runner's Bun 1.4.2
  <details>
  <summary>Details</summary>

  The self-hosted runner now provides Bun 1.4.2, which the release workflow
  uses directly. Pin CI, packageManager and @types/bun to the same version so
  tests, builds and releases run on one runtime.
  </details>

</details>

## 2026-10-05 - @r5n/sisyphus@0.13.0

**Packages**
- ✨ `@r5n/sisyphus` 0.12.2 → 0.13.0

### 🪨 Features
**Packages:** `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`0dc422e`](https://github.com/r5n-labs/clis/commit/0dc422e) feat(sisyphus): verify npm visibility after publishing
  <details>
  <summary>Details</summary>

  npm can accept a publication and only list the version minutes or hours
  later, so a successful npm publish no longer proves that a release reached
  the registry. Add release.npmVisibilityTimeout to poll each released version
  and compare its integrity with the packed artifact. Late or mismatched
  versions become report warnings and visible flags instead of failing an
  irreversible release, and the check stays off by default.
  </details>

</details>

## 2026-10-04 - @r5n/argus@0.3.3, @r5n/atlas@0.6.3, @r5n/hydra@0.11.2, @r5n/sisyphus@0.12.2

**Packages**
- 🐛 `@r5n/argus` 0.3.2 → 0.3.3
- 🐛 `@r5n/atlas` 0.6.2 → 0.6.3
- 🐛 `@r5n/hydra` 0.11.1 → 0.11.2
- 🐛 `@r5n/sisyphus` 0.12.1 → 0.12.2

### 🪨 Publish the redesigned logos
**Packages:** `@r5n/argus` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Description</summary>

  The previous patch was tagged in git but never reached npm because trusted publishing was not yet configured for Argus and Atlas.
</details>

## 2026-10-04 - @r5n/argus@0.3.2, @r5n/atlas@0.6.2, @r5n/hydra@0.11.1, @r5n/sisyphus@0.12.1

**Packages**
- 🐛 `@r5n/argus` 0.3.1 → 0.3.2
- 🐛 `@r5n/atlas` 0.6.1 → 0.6.2
- 🐛 `@r5n/hydra` 0.11.0 → 0.11.1
- 🐛 `@r5n/sisyphus` 0.12.0 → 0.12.1

### 🪨 Documentation
**Packages:** `@r5n/argus` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`cee4b11`](https://github.com/r5n-labs/clis/commit/cee4b11) docs: redesign CLI logos as geometric marks
  <details>
  <summary>Details</summary>

  Replace the uneven silhouettes with one family of bold, minimal marks that
  share a palette and a single terracotta accent, so every logo stays legible
  at README and favicon sizes. Drop the unused Sisyphus PNG because only the
  SVG logos are referenced.
  </details>

</details>

## 2026-10-03 - @r5n/argus@0.3.1, @r5n/atlas@0.6.1

**Packages**
- 🐛 `@r5n/argus` 0.3.0 → 0.3.1
- 🐛 `@r5n/atlas` 0.6.0 → 0.6.1

### 🪨 Chores
**Packages:** `@r5n/argus` · `@r5n/atlas`

<details>
<summary>Commits (1)</summary>

- [`7f3d092`](https://github.com/r5n-labs/clis/commit/7f3d092) chore: enable public Argus and Atlas releases (#45)
  <details>
  <summary>Details</summary>

  Remove the private flags from Argus and Atlas so Sisyphus can publish both bundled CLIs. Declare Argus's public registry and repository metadata, and include the complete repository licence in Atlas's archive.
  
  Document global installation and installed commands, with npm-compatible guide links and separate source development instructions.
  </details>

</details>

## 2026-10-03 - @r5n/argus@0.3.0, @r5n/atlas@0.6.0, @r5n/hydra@0.11.0, @r5n/sisyphus@0.12.0

**Packages**
- ✨ `@r5n/argus` 0.2.0 → 0.3.0
- ✨ `@r5n/atlas` 0.5.0 → 0.6.0
- ✨ `@r5n/hydra` 0.10.0 → 0.11.0
- ✨ `@r5n/sisyphus` 0.11.0 → 0.12.0

### 🪨 Features
**Packages:** `@r5n/argus` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`6559a38`](https://github.com/r5n-labs/clis/commit/6559a38) feat(argus): support Cloudflare models and refresh CLI guides (#44)
  <details>
  <summary>Details</summary>

  Allow Argus to use Cloudflare Clef and Clef Flash through a shared evaluator, with provider-aware limits, canonical model identities and saved-response recovery.
  
  Make the CLI entry points easier to read with concise READMEs, linked reference guides and recognisable mythological logos for Sisyphus, Hydra, Atlas and Argus.
  
  Install the repository-local test-audit skill, repair recovery coverage to exercise real interrupted runs and remove a duplicate validation case.
  </details>

</details>

## 2026-10-03 - @r5n/argus@0.2.0, @r5n/atlas@0.5.0, @r5n/cli-core@0.5.0, @r5n/hydra@0.10.0, @r5n/sisyphus@0.11.0, @r5n/tools@0.3.0

**Packages**
- ✨ `@r5n/argus` 0.1.0 → 0.2.0
- ✨ `@r5n/atlas` 0.4.2 → 0.5.0
- ✨ `@r5n/cli-core` 0.4.4 → 0.5.0
- ✨ `@r5n/hydra` 0.9.4 → 0.10.0
- ✨ `@r5n/sisyphus` 0.10.0 → 0.11.0
- ✨ `@r5n/tools` 0.2.2 → 0.3.0

### 🪨 Features
**Packages:** `@r5n/argus` · `@r5n/atlas` · `@r5n/cli-core` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Chores
**Packages:** `@r5n/cli-core` · `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`4632c71`](https://github.com/r5n-labs/clis/commit/4632c71) chore: json format

</details>

## 2026-09-16 - @r5n/atlas@0.4.2, @r5n/cli-core@0.4.4, @r5n/hydra@0.9.4, @r5n/sisyphus@0.10.0, @r5n/tools@0.2.2

**Packages**
- 🐛 `@r5n/atlas` 0.4.1 → 0.4.2
- 🐛 `@r5n/cli-core` 0.4.3 → 0.4.4
- 🐛 `@r5n/hydra` 0.9.3 → 0.9.4
- ✨ `@r5n/sisyphus` 0.9.1 → 0.10.0
- 🐛 `@r5n/tools` 0.2.1 → 0.2.2

### 🪨 Features
**Packages:** `@r5n/sisyphus`

<details>
<summary>Commits (2)</summary>

- [`8628434`](https://github.com/r5n-labs/clis/commit/8628434) feat(sisyphus): add roll --json for CI consumption
  <details>
  <summary>Details</summary>

  `roll` reported only a package count, so a workflow could not learn what
  was published without parsing human output. Everything needed was
  already in the release ledger — package names, old and new versions,
  per-package npm state, registries, artifact integrity, tags, stones —
  and simply never surfaced.
  
  Add a pure report builder over the ledger and a --json flag covering
  every roll mode: release, dry run, preview, publish-only, resume and
  abort. In JSON mode a single document goes to stdout, clack output is
  suppressed rather than interleaved, confirmations are skipped, and a
  failure still emits a report — including the packages that did publish
  before the failure — with human diagnostics on stderr and the same exit
  code as before.
  
  The report is versioned and always emits every field, using null and []
  rather than omission, so jq never has to distinguish absent from null.
  
  This repo's own release workflow now reads it instead of the deleted
  dist workaround, and exposes published/publishedPackages as job outputs.
  </details>
- [`acf9977`](https://github.com/r5n-labs/clis/commit/acf9977) feat(sisyphus): make the release build configurable
  <details>
  <summary>Details</summary>

  The per-package build was a hardcoded `bun run build` with no way to
  change it, disable it, or run anything at the repository root, and both
  pack guards rejected every gitignored file outright. A monorepo whose
  declarations are generated centrally therefore had no way to publish
  complete packages: it could only pack without the declarations, or be
  rejected for having pre-built ones. This repo worked around it in CI by
  deleting packages/*/dist after building.
  
  Add release.build with an argv command for the per-package build, argv
  arrays run once at the repository root before the first pack, and a list
  of globs declaring what the build writes. Declared outputs are cleaned
  before the root build and exempted from the ignored-input and pack-input
  guards; everything else stays rejected, and a declared output that Git
  tracks is refused before any build runs.
  
  Commands are spawned with an argv array rather than through a shell, so
  config strings carry no injection surface, and an absent command still
  defaults to `bun run build` so existing configs behave exactly as before.
  
  The root build runs inside the same commit-bound window as the rest of
  the pipeline: it is bound to the release commit, refuses to change
  tracked source, and does not re-run on resume when every artifact is
  already in the ledger.
  </details>

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/sisyphus` · `@r5n/tools` · `@r5n/hydra` · `@r5n/cli-core` · `@r5n/atlas`

<details>
<summary>Commits (12)</summary>

- [`eafb119`](https://github.com/r5n-labs/clis/commit/eafb119) fix(sisyphus): preserve release plans and reconcile interrupted publication
  <details>
  <summary>Details</summary>

  Keep prerelease graduation and dependency ordering consistent across previews, release PRs and archived plans. Reject invalid stones, tags, commit baselines and foreign PR URLs before they can produce incomplete releases. Recover interrupted pushes without overwriting divergent refs, validate immutable publication settings before external actions, and preserve local work during CI release preparation.
  </details>
- [`a34aee1`](https://github.com/r5n-labs/clis/commit/a34aee1) fix(hydra): preserve runner state across lifecycle failures
  <details>
  <summary>Details</summary>

  Track completed registrations and removals as they happen so partial failures remain recoverable. Publish only complete downloads, stop the selected detached process group, update each stale runner and reject unknown options before mutation. Keep runner binaries under explicit Hydra update control.
  </details>
- [`d6804ce`](https://github.com/r5n-labs/clis/commit/d6804ce) fix(core): validate CLI input and preserve persisted configuration
  <details>
  <summary>Details</summary>

  Reject malformed numeric options and unsafe interactive routing before commands can apply destructive defaults. Preserve declared negated aliases and provide command-scoped option checks without breaking passthrough. Save configuration atomically, retain unreadable files and isolate nested defaults; include framework tests in type checking.
  </details>
- [`cb068b9`](https://github.com/r5n-labs/clis/commit/cb068b9) fix(tools): preserve setup state and immutable publication settings
  <details>
  <summary>Details</summary>

  Keep frozen lockfiles during retries, install setup dependencies before hooks run, and preserve existing workspace catalogues and scripts. Honour access and prerelease channels from packed manifests, keep dry runs offline, and make builder and packing failures deterministic and recoverable. Resume saved releases even after their pending stones have been archived.
  </details>
- [`d0892b1`](https://github.com/r5n-labs/clis/commit/d0892b1) fix(atlas): validate command inputs and write private files atomically
  <details>
  <summary>Details</summary>

  Reject misspelled options and malformed profile references before selecting defaults or writing files. Preserve existing files on failed writes, report configuration errors consistently in JSON mode, and distinguish missing commands from invalid working directories.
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
- [`20eb27e`](https://github.com/r5n-labs/clis/commit/20eb27e) fix(sisyphus): make roll --json output trustworthy
  <details>
  <summary>Details</summary>

  Three unrelated code paths wrote to stdout during a JSON roll — an
  unguarded cycle warning in publish-only, StoneManager's malformed-stone
  warning, and a gh release create call missing .quiet() — any of which
  corrupted the document a CI job parses. Rather than chase each caller,
  JSON mode now routes stdout to stderr for the duration of the run and
  restores it only to print the report, so no library can pollute it. The
  gh call is quietened regardless.
  
  A --resume that failed reported an empty release: the report context was
  assigned only after resume() returned, so a partial publish emitted
  published:false with no packages while versions were live on the
  registry. The failure path now falls back to the active ledger.
  
  The report also claimed tags that were never created, because the ledger
  records them at plan time; it now reports them only once tagging is
  confirmed. Failure reports carry the cause chain, which previously
  existed only on the human path via logErrorCauses.
  
  The release workflow no longer discards the report when the roll fails —
  it prints it, still writes the job outputs, and then exits with the
  roll's status, so a partial publish is visible instead of vanishing with
  the runner temp directory.
  
  Also: the release build config validates array shape and rejects '..'
  inside output globs, the cycle fallback in orderForRelease breaks the
  most-blocking node instead of dumping the remainder alphabetically (so a
  satisfiable constraint is no longer violated and only forced nodes are
  reported), and packages/sisyphus/tsconfig.json finally includes tests/ —
  which was hiding six type errors, one of them the reason the new build
  tests never exercised a configured build.
  </details>
- [`dd05b10`](https://github.com/r5n-labs/clis/commit/dd05b10) fix(sisyphus): close defects found reviewing the release-correctness work
  <details>
  <summary>Details</summary>

  Archived stones are now written from the planned stone rather than
  renamed from disk, so a stone that config.ignore strips still hashes
  identically when roll --publishOnly replays it. Without this, any
  repository using ignore hit "Prepared release plan has changed" after
  its release PR merged.
  
  An emptied stone no longer constrains the release channel, and a release
  PR whose stones reference nothing releasable now skips instead of
  failing the job. sis pr skips the same way when every affected package
  is ignored.
  
  Leaving a prerelease is decided per release, not per package: a
  dependency bump keeps its channel unless the release itself is
  graduating, which it is when an explicitly selected package is leaving a
  prerelease. The previous commit graduated unconditionally, which would
  have shipped an unrelated in-flight rc as stable; before that,
  dependents were stranded on the channel their dependency had left.
  
  The npm dist-tag derivation no longer truncates hyphenated tags into a
  shared channel, and refuses to fall back to the configured stable tag
  when a prerelease has no valid dist-tag, instead of silently publishing
  a prerelease as latest.
  
  Also: a caret range on a 0.0.x version is invalidated by a minor bump; a
  prerelease tag must be a single identifier, so "beta.4" can no longer
  produce a version lower than the current one; commits without a package
  list no longer crash the merge; semver rejects numeric identifiers past
  MAX_SAFE_INTEGER; changeset migration reports unsupported bump types
  instead of dropping the package; and roll --json reports the dist-tag
  the release will actually publish with.
  </details>
- [`a86ea07`](https://github.com/r5n-labs/clis/commit/a86ea07) fix(sisyphus): graduate dependents when a release leaves a prerelease
  <details>
  <summary>Details</summary>

  A dependency bump preserved whatever prerelease channel the package was
  already on, so an untagged release moved the directly selected packages
  to stable while every induced dependent stayed on the channel. A stable
  2.0.0 shipped alongside dependents pinned to it at 1.0.2-beta.3.
  
  Since a merged release must now agree on one prerelease tag, an untagged
  stone unambiguously means "go stable", and every package in it should
  leave the channel. Drop the special case: a dependency bump follows the
  release channel like any other bump.
  </details>
- [`74707c5`](https://github.com/r5n-labs/clis/commit/74707c5) fix(sisyphus): correct prerelease arithmetic and stone merging
  <details>
  <summary>Details</summary>

  VersionCalculator passed the base version through untouched whenever a
  prerelease tag was present and never read the bump at all, so 1.0.0 with
  a minor bump and a beta tag produced 1.0.0-beta.1: a version that sorts
  below the already published 1.0.0, and one where a breaking change was
  indistinguishable from a typo fix. Parsing was split() and parseInt with
  no validation, so "invalid" produced NaN.0.1 and PackageUpdater wrote it
  straight into package.json.
  
  Add a strict semver module and rebuild the calculator on node-semver inc
  semantics, where a release-level increment applied to a version that
  already carries a prerelease drops the prerelease onto the core instead
  of advancing it. Because the core already encodes base plus accumulated
  bump, entering, continuing, escalating and leaving a prerelease all come
  out right with no persisted state:
  
    1.0.0        + minor + beta => 1.1.0-beta.0
    1.1.0-beta.0 + patch + beta => 1.1.0-beta.1
    1.1.0-beta.1 + major + beta => 2.0.0-beta.0
    1.1.0-beta.1 + patch        => 1.1.0
  
  Every stable path is unchanged. Invalid versions, unknown bump types, a
  normal bump applied to a snapshot version, and a prerelease tag that
  would move a version backwards are now rejected before anything is
  written.
  
  Stone.merge omitted Snapshot from its collect loop, so snapshot packages
  vanished whenever a second stone was pending, and it resolved
  conflicting prerelease tags by silently taking the first, applying it to
  every package in the merge. Snapshots are now collected, a package
  requested as both a snapshot and a normal release is a hard error, and
  the merge set must be tag homogeneous. Commits dedupe by hash with their
  package attribution unioned, and mergeAll no longer short-circuits on a
  single stone, so one stone listing a package under two bump keys can no
  longer produce a duplicate git tag mid-release.
  
  The npm dist-tag now follows the release channel instead of publishing
  every prerelease as latest.
  </details>
- [`d5ff33e`](https://github.com/r5n-labs/clis/commit/d5ff33e) fix(sisyphus): propagate dependents transitively and honour ignore
  <details>
  <summary>Details</summary>

  Dependent discovery walked exactly one hop from the initially selected
  packages, so a change to a package deep in the graph left its indirect
  consumers pinned to a stale version. It also derived edges from
  dependencies and devDependencies only, ignoring peerDependencies and
  optionalDependencies, which PublishManifest resolves at pack time.
  
  Replace findDependencyPackages with a worklist that runs to a fixed
  point over the bump lattice, so cycles terminate and output is sorted.
  Package now carries the workspace edges it declares, with the kind and
  the specifier retained, and WorkspaceScanner no longer owns graph
  semantics.
  
  Release-bearing edge kinds and range awareness are configurable via the
  new dependents config. Both defaults reproduce today's release sets:
  every kind is release bearing, and every dependent is released
  regardless of whether its published range still admits the new version.
  devDependencies stay in the defaults because bundled CLIs inline their
  workspace dependencies at build time.
  
  config.ignore was written by migrate but read nowhere. It is now
  enforced when seeding, when propagating, and when materialising a
  release plan, and propagation never traverses through an ignored
  package.
  
  Release sets are now topologically ordered so a dependency is tagged and
  published before the dependent that pins it.
  </details>

</details>

### 🪨 Tests
**Packages:** `@r5n/sisyphus`

<details>
<summary>Commits (2)</summary>

- [`6b41476`](https://github.com/r5n-labs/clis/commit/6b41476) test(sisyphus): make the pack-race fixtures deterministic
  <details>
  <summary>Details</summary>

  The pack watcher slept 100 ms and hoped the orchestrator was mid-pack by
  then; under load the mutation landed before the post-build source check
  and the test reported the wrong guard. Wait for the staging directory
  the orchestrator creates right before packing instead, which pins the
  mutation to the window the test is actually about.
  
  Raise the bun test timeout to 30 s: the release suites spawn git, npm and
  bun per test and exceed the 5 s default on a busy runner.
  </details>
- [`5353552`](https://github.com/r5n-labs/clis/commit/5353552) test(sisyphus): pin the archived-stone fix and close review leftovers
  <details>
  <summary>Details</summary>

  The archive fix shipped without a regression test; add one that fails
  against the previous rename-the-file behaviour and passes against the
  written-from-plan behaviour.
  
  Also: drop the unreachable Exit around Bun.Glob matching rather than
  leave dead error handling, kill the build subprocess if draining its
  streams rejects, and report the release commit for a release that
  creates no ledger, so a tags-only roll --json no longer says null.
  </details>

</details>

### 🪨 Build
**Packages:** `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`243d6bc`](https://github.com/r5n-labs/clis/commit/243d6bc) build(sisyphus): raise the bundle budget to 256 KB
  <details>
  <summary>Details</summary>

  The release-correctness work grew the bundle to 245 KB, past the 240 KB
  guard, so the build failed on a clean checkout.
  </details>

</details>

### 🪨 Chores
**Packages:** `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

### 🪨 Tests
**Packages:** `@r5n/tools`

<details>
<summary>Commits (1)</summary>

- [`e9b35d1`](https://github.com/r5n-labs/clis/commit/e9b35d1) test(tools): restore PATH when delegating npm calls
  <details>
  <summary>Details</summary>

  A package-manager dispatcher can resolve npm by name after removing its own shim directory. Keeping the test interception directory on that path re-enters the interceptor and can hang indefinitely. Delegate with the original PATH and include captured subprocess output in failure diagnostics.
  </details>

</details>

### 🪨 CI
**Packages:** `@r5n/tools`

<details>
<summary>Commits (1)</summary>

- [`1a827f2`](https://github.com/r5n-labs/clis/commit/1a827f2) ci: isolate Bun installations for concurrent runners
  <details>
  <summary>Details</summary>

  Self-hosted jobs share a home directory, so restoring Bun into the default path can overwrite an executable another job is starting. Install the selected version beneath each job's temporary directory and reuse the workspace setup action for frozen dependency installation.
  </details>

</details>

## 2026-08-03 - @r5n/atlas@0.4.1, @r5n/cli-core@0.4.3, @r5n/sisyphus@0.9.1, @r5n/tools@0.2.1, @r5n/hydra@0.9.3

**Packages**
- 🐛 `@r5n/atlas` 0.4.0 → 0.4.1
- 🐛 `@r5n/cli-core` 0.4.2 → 0.4.3
- 🐛 `@r5n/sisyphus` 0.9.0 → 0.9.1
- 🐛 `@r5n/tools` 0.2.0 → 0.2.1
- 📦 `@r5n/hydra` 0.9.2 → 0.9.3

### 🪨 Bug fixes
**Packages:** `@r5n/atlas` · `@r5n/cli-core` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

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

</details>

## 2026-07-28 - @r5n/atlas@0.4.0, @r5n/sisyphus@0.9.0, @r5n/cli-core@0.4.2, @r5n/hydra@0.9.2

**Packages**
- ✨ `@r5n/atlas` 0.3.0 → 0.4.0
- ✨ `@r5n/sisyphus` 0.8.2 → 0.9.0
- 🐛 `@r5n/cli-core` 0.4.1 → 0.4.2
- 🐛 `@r5n/hydra` 0.9.1 → 0.9.2

### 🪨 feat: harden profile and release workflows
**Packages:** `@r5n/atlas` · `@r5n/sisyphus` · `@r5n/cli-core` · `@r5n/hydra`

<details>
<summary>Description</summary>

  Release commits now require a valid commit.email whenever commit.author is set; rolls fail early with 'Invalid release commit author' instead of git's pattern-search fallback. Configs written by older 'sis init' inherit the default email automatically; set both keys, or clear both, to control the release identity.
</details>

## 2026-07-20 - @r5n/sisyphus@0.8.2

**Packages**
- 🐛 `@r5n/sisyphus` 0.8.1 → 0.8.2

### 🪨 Update GitHub Actions to Node 24
**Packages:** `@r5n/sisyphus`



## 2026-07-20 - @r5n/cli-core@0.4.1, @r5n/hydra@0.9.1, @r5n/sisyphus@0.8.1

**Packages**
- 🐛 `@r5n/cli-core` 0.4.0 → 0.4.1
- 🐛 `@r5n/hydra` 0.9.0 → 0.9.1
- 📦 `@r5n/sisyphus` 0.8.0 → 0.8.1

### 🪨 Improve CLI help and cleanup safety
**Packages:** `@r5n/cli-core` · `@r5n/hydra`



## 2026-07-20 - @r5n/atlas@0.3.0, @r5n/cli-core@0.4.0, @r5n/hydra@0.9.0, @r5n/sisyphus@0.8.0, @r5n/tools@0.2.0

**Packages**
- ✨ `@r5n/atlas` 0.2.0 → 0.3.0
- ✨ `@r5n/cli-core` 0.3.0 → 0.4.0
- ✨ `@r5n/hydra` 0.8.0 → 0.9.0
- ✨ `@r5n/sisyphus` 0.7.0 → 0.8.0
- ✨ `@r5n/tools` 0.1.0 → 0.2.0

### 🪨 Features
**Packages:** `@r5n/atlas` · `@r5n/cli-core` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (4)</summary>

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup
- [`bed3777`](https://github.com/r5n-labs/clis/commit/bed3777) feat(sisyphus): publish manifests with resolved workspace and catalog protocols
- [`9feb9f3`](https://github.com/r5n-labs/clis/commit/9feb9f3) feat(hydra): support organization-level runners
- [`3023901`](https://github.com/r5n-labs/clis/commit/3023901) feat(sisyphus): install sis bin alias alongside sisyphus

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/sisyphus` · `@r5n/tools` · `@r5n/hydra`

<details>
<summary>Commits (5)</summary>

- [`6b18017`](https://github.com/r5n-labs/clis/commit/6b18017) fix(sisyphus): preserve package.json formatting when bumping versions
- [`faf57dd`](https://github.com/r5n-labs/clis/commit/faf57dd) fix(tools): reject publishing manifests that depend on private workspace packages
- [`c164b2f`](https://github.com/r5n-labs/clis/commit/c164b2f) fix(sisyphus): reject publishing manifests that depend on private workspace packages
- [`1d37241`](https://github.com/r5n-labs/clis/commit/1d37241) fix(hydra): drop runtime dependency on private cli-core (published manifest was uninstallable)
- [`c4ebacc`](https://github.com/r5n-labs/clis/commit/c4ebacc) fix(sisyphus): make release committer match the configured author

</details>

### 🪨 Documentation
**Packages:** `@r5n/atlas` · `@r5n/cli-core` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

</details>

### 🪨 Chores
**Packages:** `@r5n/atlas` · `@r5n/cli-core` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (3)</summary>

- [`9079453`](https://github.com/r5n-labs/clis/commit/9079453) chore: restore manifest formatting and sync lockfile after release
- [`28d36e3`](https://github.com/r5n-labs/clis/commit/28d36e3) chore: rebrand release identity to r5n-bot and add sisyphus logo
- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

</details>

## 2026-07-20 - @r5n/sisyphus@0.7.0, @r5n/hydra@0.8.0, @r5n/tools@0.1.0, @r5n/atlas@0.2.0, @r5n/cli-core@0.3.0

**Packages**
- ✨ `@r5n/sisyphus` 0.6.0 → 0.7.0
- ✨ `@r5n/hydra` 0.7.0 → 0.8.0
- ✨ `@r5n/tools` 0.0.2 → 0.1.0
- ✨ `@r5n/atlas` 0.1.2 → 0.2.0
- ✨ `@r5n/cli-core` 0.2.2 → 0.3.0

### 🪨 Features
**Packages:** `@r5n/sisyphus` · `@r5n/hydra`

<details>
<summary>Commits (3)</summary>

- [`bed3777`](https://github.com/r5n-labs/clis/commit/bed3777) feat(sisyphus): publish manifests with resolved workspace and catalog protocols
- [`9feb9f3`](https://github.com/r5n-labs/clis/commit/9feb9f3) feat(hydra): support organization-level runners
- [`3023901`](https://github.com/r5n-labs/clis/commit/3023901) feat(sisyphus): install sis bin alias alongside sisyphus

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/tools` · `@r5n/sisyphus` · `@r5n/hydra`

<details>
<summary>Commits (4)</summary>

- [`faf57dd`](https://github.com/r5n-labs/clis/commit/faf57dd) fix(tools): reject publishing manifests that depend on private workspace packages
- [`c164b2f`](https://github.com/r5n-labs/clis/commit/c164b2f) fix(sisyphus): reject publishing manifests that depend on private workspace packages
- [`1d37241`](https://github.com/r5n-labs/clis/commit/1d37241) fix(hydra): drop runtime dependency on private cli-core (published manifest was uninstallable)
- [`c4ebacc`](https://github.com/r5n-labs/clis/commit/c4ebacc) fix(sisyphus): make release committer match the configured author

</details>

### 🪨 Documentation
**Packages:** `@r5n/atlas` · `@r5n/cli-core` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

</details>

### 🪨 Chores
**Packages:** `@r5n/sisyphus` · `@r5n/atlas` · `@r5n/cli-core` · `@r5n/hydra` · `@r5n/tools`

<details>
<summary>Commits (2)</summary>

- [`28d36e3`](https://github.com/r5n-labs/clis/commit/28d36e3) chore: rebrand release identity to r5n-bot and add sisyphus logo
- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

</details>

### 🪨 Features
**Packages:** `@r5n/atlas` · `@r5n/cli-core` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup

</details>

## 2026-07-19 - @r5n/sisyphus@0.6.0, @r5n/hydra@0.7.0, @r5n/atlas@0.1.2, @r5n/cli-core@0.2.2, @r5n/tools@0.0.2

**Packages**
- ✨ `@r5n/sisyphus` 0.5.1 → 0.6.0
- ✨ `@r5n/hydra` 0.6.0 → 0.7.0
- 🐛 `@r5n/atlas` 0.1.1 → 0.1.2
- 🐛 `@r5n/cli-core` 0.2.1 → 0.2.2
- 🐛 `@r5n/tools` 0.0.1 → 0.0.2

### 🪨 Features
**Packages:** `@r5n/sisyphus` · `@r5n/hydra`

<details>
<summary>Commits (3)</summary>

- [`bed3777`](https://github.com/r5n-labs/clis/commit/bed3777) feat(sisyphus): publish manifests with resolved workspace and catalog protocols
- [`9feb9f3`](https://github.com/r5n-labs/clis/commit/9feb9f3) feat(hydra): support organization-level runners
- [`3023901`](https://github.com/r5n-labs/clis/commit/3023901) feat(sisyphus): install sis bin alias alongside sisyphus

</details>

### 🪨 Documentation
**Packages:** `@r5n/atlas` · `@r5n/cli-core` · `@r5n/hydra` · `@r5n/sisyphus`

<details>
<summary>Commits (1)</summary>

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

</details>

### 🪨 Chores
**Packages:** `@r5n/atlas` · `@r5n/cli-core` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

</details>

## 2026-07-19 - @r5n/hydra@0.6.0, @r5n/atlas@0.1.1, @r5n/sisyphus@0.5.1, @r5n/tools@0.0.1, @r5n/cli-core@0.2.1

**Packages**
- ✨ `@r5n/hydra` 0.5.8 → 0.6.0
- 🐛 `@r5n/atlas` 0.1.0 → 0.1.1
- 🐛 `@r5n/sisyphus` 0.5.0 → 0.5.1
- 🐛 `@r5n/tools` 0.0.0 → 0.0.1
- 🐛 `@r5n/cli-core` 0.2.0 → 0.2.1

### 🪨 Features
**Packages:** `@r5n/hydra`

<details>
<summary>Commits (1)</summary>

- [`8a6db08`](https://github.com/r5n-labs/clis/commit/8a6db08) feat(hydra): add logs command for inspecting runner job logs

</details>

### 🪨 Bug fixes
**Packages:** `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/tools` · `@r5n/cli-core`

<details>
<summary>Commits (4)</summary>

- [`1e05c63`](https://github.com/r5n-labs/clis/commit/1e05c63) fix(tools): resolve workspace and catalog protocols on publish with manifest restore
- [`5cc709f`](https://github.com/r5n-labs/clis/commit/5cc709f) fix(sisyphus): use spinner error styling on failure paths
- [`0edd9d6`](https://github.com/r5n-labs/clis/commit/0edd9d6) fix(core): support help command and drop duplicate clack instruction hints
- [`fd66bc2`](https://github.com/r5n-labs/clis/commit/fd66bc2) fix(tsconfig): remove deprecated downlevelIteration to unblock CI
  <details>
  <summary>Details</summary>

  Option is deprecated as of TS 5.5+ and TS5101 fails the build with a
  non-zero exit. Target is ESNext so the flag has no runtime effect anyway.
  
  Also picks up a Biome auto-format on package.json (workspaces field).
  </details>

</details>

### 🪨 Tests
**Packages:** `@r5n/cli-core` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (1)</summary>

- [`4454834`](https://github.com/r5n-labs/clis/commit/4454834) test(core,sisyphus): add unit tests for pure functions (#11)

</details>

### 🪨 Chores
**Packages:** `@r5n/cli-core` · `@r5n/atlas` · `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/tools`

<details>
<summary>Commits (5)</summary>

- [`ca3072d`](https://github.com/r5n-labs/clis/commit/ca3072d) chore: format package manifests with biome
- [`5ffd491`](https://github.com/r5n-labs/clis/commit/5ffd491) chore: bumps
- [`96ead19`](https://github.com/r5n-labs/clis/commit/96ead19) chore(deps): bump the dependencies group with 5 updates (#19)
  <details>
  <summary>Details</summary>

  Co-authored-by: dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>
  </details>
- [`5d3f8bc`](https://github.com/r5n-labs/clis/commit/5d3f8bc) chore: update workflows
- [`151af94`](https://github.com/r5n-labs/clis/commit/151af94) chore(deps): bump the dependencies group with 4 updates (#3)
  <details>
  <summary>Details</summary>

  Co-authored-by: dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>
  </details>

</details>

### 🪨 Other changes
**Packages:** `@r5n/hydra` · `@r5n/sisyphus` · `@r5n/tools` · `@r5n/cli-core` · `@r5n/atlas`

<details>
<summary>Commits (6)</summary>

- [`698f737`](https://github.com/r5n-labs/clis/commit/698f737) [r5n-86] [Hydra] `update` command (#17)
- [`b06781a`](https://github.com/r5n-labs/clis/commit/b06781a) [r5n-64] `hydra` cli (#16)
- [`32916fb`](https://github.com/r5n-labs/clis/commit/32916fb) [r5n-0] gitlab support, `actions` command improvements/fixes (#14)
- [`644bde3`](https://github.com/r5n-labs/clis/commit/644bde3) [r5n-83] `actions` command (#7)
- [`3764b4b`](https://github.com/r5n-labs/clis/commit/3764b4b) [R5N-80] Add `pr` command to create stones from pull requests (#4)
  <details>
  <summary>Details</summary>

  Co-authored-by: Ice <17621507+ice-chillios@users.noreply.github.com>
  </details>
- [`b1cd013`](https://github.com/r5n-labs/clis/commit/b1cd013) :tada

</details>

## 2026-03-07

**Packages**
- ✨ `@r5n/cli-core` 0.1.0 → 0.2.0
- ✨ `@r5n/sisyphus` 0.4.8 → 0.5.0

### 🪨 Rewrite from utility library to class-based CLI framework
**Packages:** `@r5n/cli-core`

<details>
<summary>Description</summary>

  Transformed from a utility library (colors, git helpers, error handling, fuzzy matching) into a full CLI framework.
  
  New abstractions:
  - AbstractCLI: command routing, dual-mode (direct + interactive), global args, error boundaries
  - AbstractCommand: typed args/positionals with inference, subcommand composition, lifecycle hooks
  - ConfigManager: typed JSON persistence with deep merge
  - Exit/Cancel error classes with built-in handling
  
  CLIs now extend the framework instead of wiring up their own dispatch.
</details>

### 🪨 Rewrite to class-based architecture with immutable domain model
**Packages:** `@r5n/sisyphus`

<details>
<summary>Description</summary>

  Complete rewrite from function-based commands to class-based OOP with domain-driven design.
  
  Key changes:
  - Commands: standalone functions → classes extending BaseCommand with typed context
  - Domain: plain types → immutable objects (Package, Stone, Commit) with static factories and withX() transformers
  - Storage: markdown table stones → JSON files
  - Services: scattered helpers → clear service classes (WorkspaceScanner, StoneManager, ChangelogGenerator, etc.)
</details>
