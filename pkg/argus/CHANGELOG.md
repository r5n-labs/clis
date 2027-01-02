# @r5n/argus

## ✨ 0.13.0 (2027-01-02)

### 🪨 Features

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

### 🪨 Performance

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

### 🪨 Tests

- [`8800e35`](https://github.com/r5n-labs/clis/commit/8800e35) test: wait for what happens instead of for a time (#353)
  <details>
  <summary>Details</summary>

  Some tests slept for a moment and expected something to have happened by then,
  or gave up after a few seconds, and failed on a machine under load. They now
  wait for the file, the process or the lock that they need: up to 30 seconds
  or longer, and say what was missing. Files that a test waits for and then reads
  are written under another name and renamed.
  </details>

### 🪨 CI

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

### 🪨 Bug fixes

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

## ✨ 0.12.0 (2027-01-01)

### 🪨 Features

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

### 🪨 Performance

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

### 🪨 Tests

- [`8800e35`](https://github.com/r5n-labs/clis/commit/8800e35) test: wait for what happens instead of for a time (#353)
  <details>
  <summary>Details</summary>

  Some tests slept for a moment and expected something to have happened by then,
  or gave up after a few seconds, and failed on a machine under load. They now
  wait for the file, the process or the lock that they need: up to 30 seconds
  or longer, and say what was missing. Files that a test waits for and then reads
  are written under another name and renamed.
  </details>

### 🪨 CI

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

## ✨ 0.11.0 (2027-01-01)

### 🪨 Features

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

### 🪨 Bug fixes

- [`33e5e7f`](https://github.com/r5n-labs/clis/commit/33e5e7f) fix: start the platform package of the launcher's own version (#327)
  <details>
  <summary>Details</summary>

  Since the launchers start no other program where npm and Bun put the
  packages, they look for the platform package beside their own first and
  in their own `node_modules` second. Node looks the other way round, and
  so does the slower search of the same launchers.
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

### 🪨 Build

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

## 🐛 0.10.3 (2026-12-29)

### 🪨 Performance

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

### 🪨 CI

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

## 🐛 0.10.2 (2026-12-28)

### 🪨 Refactoring

- [`9848968`](https://github.com/r5n-labs/clis/commit/9848968) refactor: move the packages to pkg and what they share beside it (#284)

## 🐛 0.10.1 (2026-12-28)

### 🪨 Performance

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

### 🪨 Chores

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

## ✨ 0.10.0 (2026-12-28)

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

### 🪨 Bug fixes

- [`a838283`](https://github.com/r5n-labs/clis/commit/a838283) fix(launchers): refuse an empty program file (#274)
  <details>
  <summary>Details</summary>

  An interrupted installation can leave an empty program file. Some shells run an empty executable as a script that succeeds, so `atlas`, `sis`, `hydra` and `argus` did nothing and ended with 0.
  
  - The four launchers take an empty program file for a missing one: they look further up, and otherwise say that the platform package is not installed, and end with 1.
  - The launcher test has both cases, an empty program alone and an empty one below a whole one, and gives every program that it starts a home of its own.
  
  All four launcher tests and `blood-packaging.test.ts` pass on macOS, with sh and with dash; Linux runs in CI. Each of the three rules was broken on purpose once, and the tests noticed.
  </details>

## ✨ 0.9.0 (2026-12-27)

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

## ✨ 0.8.0 (2026-12-27)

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

### 🪨 Bug fixes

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

### 🪨 Documentation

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

## 📦 0.7.6 (2026-12-26)

### Dependency updates
- `@r5n/cli-core` 0.8.5 → 0.8.6
- `@r5n/tools` 0.11.0 → 0.12.0

## 📦 0.7.5 (2026-12-26)

### Dependency updates
- `@r5n/cli-core` 0.8.4 → 0.8.5
- `@r5n/tools` 0.10.0 → 0.11.0

## 📦 0.7.4 (2026-12-25)

### Dependency updates
- `@r5n/cli-core` 0.8.3 → 0.8.4
- `@r5n/tools` 0.9.0 → 0.10.0

## 📦 0.7.3 (2026-12-24)

### Dependency updates
- `@r5n/cli-core` 0.8.2 → 0.8.3
- `@r5n/tools` 0.8.0 → 0.9.0

## 📦 0.7.2 (2026-12-23)

### Dependency updates
- `@r5n/cli-core` 0.8.1 → 0.8.2
- `@r5n/tools` 0.7.0 → 0.8.0

## 🐛 0.7.1 (2026-12-23)

### 🪨 Bug fixes

- [`636e411`](https://github.com/r5n-labs/clis/commit/636e411) fix: close the races and crash windows found by TLA+ model checking (#200)
  <details>
  <summary>Details</summary>

  Model checking the CLIs with TLA+ found 17 races and crash windows across core, sisyphus, hydra, atlas, argus and ariadne. Each fix carries a regression test that fails on the previous behaviour.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.8.0 → 0.8.1
- `@r5n/tools` 0.6.0 → 0.7.0

## ✨ 0.7.0 (2026-12-10)

### 🪨 feat(argus): send Clef models to a self-hosted System One endpoint

<details>
<summary>Description</summary>

  CLEF_API_URL with CLEF_API_KEY moves clef, and CLEF_FLASH_API_URL with CLEF_FLASH_API_KEY moves clef-flash, from Cloudflare Workers AI to a self-hosted service that speaks the System One protocol and answers with the TypeSafe-shaped body. The variables are read from the environment only, follow the TYPESAFE_API_URL rules, and give the answers their own cache identity, so existing Workers AI caches stay valid. Each model reads only its own pair, so one host never receives another host's key. Ariadne passes the URL variables to every argus step and the keys to argus run only, and its trust prompt names them.
</details>

### 🪨 feat(argus): fold the command surface into run, report, init and config

<details>
<summary>Description</summary>

  Behaviour change: argus check becomes argus run --dry-run with the same JSON document plus skipped; argus verify --import <file> becomes argus report verify <file>; report evidence and report batch fold into report show and report export <n>; report html and report create --html become report export --html; report create loses --llm and --summary; config show becomes argus config --json; config preset add, question add, edit and remove become config preset <names...> and config question <group> [id] [--file] [--remove]; config set needs both its key and its value; preset upgrade and the comments and tests presets are gone. Every removed path exits 2 with RetiredCommand and a hint that names its replacement. argus --help groups run and report before init and config and suggests the next command from local state. A file that a grammar cannot parse is listed in skipped instead of failing the plan, and config, init, transport and report failures keep their causes. report export --html saves the verdict template for every check, and its --json result names that template as verdictFile beside path instead of writing it to stderr. Ariadne starts argus run --dry-run and argus report verify, and warns when argus skipped a changed file. Upgrade argus and Ariadne together: an older Ariadne starts argus check, which argus 0.7 rejects with exit 2 and RetiredCommand, and this Ariadne fails against argus 0.6 on the unknown run --dry-run option.
</details>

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

### Dependency updates
- `@r5n/cli-core` 0.7.7 → 0.8.0
- `@r5n/tools` 0.5.6 → 0.6.0

## 📦 0.6.6 (2026-12-05)

### Dependency updates
- `@r5n/cli-core` 0.7.6 → 0.7.7
- `@r5n/tools` 0.5.5 → 0.5.6

## 🐛 0.6.5 (2026-12-05)

### 🪨 Build

- [`a531269`](https://github.com/r5n-labs/clis/commit/a531269) build(tools): update the launcher line of every CLI (#150)
  <details>
  <summary>Details</summary>

  Every published CLI starts through the same launcher line. It already names the Bun config file; name the environment file the same way, check the built launchers on Linux and state the oldest Bun release argus runs on.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.7.5 → 0.7.6
- `@r5n/tools` 0.5.4 → 0.5.5

## 🐛 0.6.4 (2026-12-05)

### 🪨 Refactoring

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

### Dependency updates
- `@r5n/cli-core` 0.7.4 → 0.7.5
- `@r5n/tools` 0.5.3 → 0.5.4

## 🐛 0.6.3 (2026-12-03)

### 🪨 Refactoring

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

### Dependency updates
- `@r5n/cli-core` 0.7.3 → 0.7.4
- `@r5n/tools` 0.5.2 → 0.5.3

## 🐛 0.6.2 (2026-12-03)

### 🪨 Refactoring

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

### Dependency updates
- `@r5n/cli-core` 0.7.2 → 0.7.3
- `@r5n/tools` 0.5.1 → 0.5.2

## 📦 0.6.1 (2026-12-03)

### Dependency updates
- `@r5n/cli-core` 0.7.1 → 0.7.2
- `@r5n/tools` 0.5.0 → 0.5.1

## ✨ 0.6.0 (2026-12-02)

### 🪨 Features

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

## ✨ 0.5.0 (2026-12-02)

### 🪨 Features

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

## 📦 0.4.1 (2026-12-01)

### Dependency updates
- `@r5n/cli-core` 0.7.0 → 0.7.1
- `@r5n/tools` 0.4.0 → 0.5.0

## ✨ 0.4.0 (2026-12-01)

### 🪨 Breaking changes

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

### 🪨 Breaking changes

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

### 🪨 Tests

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

### Dependency updates
- `@r5n/cli-core` 0.6.1 → 0.7.0
- `@r5n/tools` 0.3.1 → 0.4.0

## 📦 0.3.6 (2026-11-30)

### Dependency updates
- `@r5n/cli-core` 0.6.0 → 0.6.1
- `@r5n/hydra` 0.13.0 → 1.0.0

## 📦 0.3.5 (2026-11-29)

### Dependency updates
- `@r5n/cli-core` 0.5.1 → 0.6.0
- `@r5n/hydra` 0.12.0 → 0.13.0

## 🐛 0.3.4 (2026-10-05)

### 🪨 Tests

- [`a640f68`](https://github.com/r5n-labs/clis/commit/a640f68) test(argus): keep gettext cases with the gettext parser tests
  <details>
  <summary>Details</summary>

  Move the gettext context, plural and source location cases out of the GDScript
  tests and drop a row that duplicated the trailing garbage case.
  </details>
- [`f68e926`](https://github.com/r5n-labs/clis/commit/f68e926) test(argus): remove duplicated and circular review tests
  <details>
  <summary>Details</summary>

  Drop an HTML report test whose contracts belong to stronger viewer, render and
  snapshot tests, remove a fingerprint assertion computed by the helper under
  test, fold the comment preset upgrade into the config upgrade table with the
  missing naming row, and keep only the translation row that proves decoding.
  </details>

### Dependency updates
- `@r5n/sisyphus` 0.13.0 → 0.13.1
- `@r5n/atlas` 0.6.3 → 0.6.4
- `@r5n/hydra` 0.11.2 → 0.11.3
- `@r5n/tools` 0.3.0 → 0.3.1

## 🐛 0.3.3 (2026-10-04)

### 🪨 Publish the redesigned logos

<details>
<summary>Description</summary>

  The previous patch was tagged in git but never reached npm because trusted publishing was not yet configured for Argus and Atlas.
</details>

## 🐛 0.3.2 (2026-10-04)

### 🪨 Documentation

- [`cee4b11`](https://github.com/r5n-labs/clis/commit/cee4b11) docs: redesign CLI logos as geometric marks
  <details>
  <summary>Details</summary>

  Replace the uneven silhouettes with one family of bold, minimal marks that
  share a palette and a single terracotta accent, so every logo stays legible
  at README and favicon sizes. Drop the unused Sisyphus PNG because only the
  SVG logos are referenced.
  </details>

## 🐛 0.3.1 (2026-10-03)

### 🪨 Chores

- [`7f3d092`](https://github.com/r5n-labs/clis/commit/7f3d092) chore: enable public Argus and Atlas releases (#45)
  <details>
  <summary>Details</summary>

  Remove the private flags from Argus and Atlas so Sisyphus can publish both bundled CLIs. Declare Argus's public registry and repository metadata, and include the complete repository licence in Atlas's archive.
  
  Document global installation and installed commands, with npm-compatible guide links and separate source development instructions.
  </details>

## ✨ 0.3.0 (2026-10-03)

### 🪨 Features

- [`6559a38`](https://github.com/r5n-labs/clis/commit/6559a38) feat(argus): support Cloudflare models and refresh CLI guides (#44)
  <details>
  <summary>Details</summary>

  Allow Argus to use Cloudflare Clef and Clef Flash through a shared evaluator, with provider-aware limits, canonical model identities and saved-response recovery.
  
  Make the CLI entry points easier to read with concise READMEs, linked reference guides and recognisable mythological logos for Sisyphus, Hydra, Atlas and Argus.
  
  Install the repository-local test-audit skill, repair recovery coverage to exercise real interrupted runs and remove a duplicate validation case.
  </details>

## ✨ 0.2.0 (2026-10-03)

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
