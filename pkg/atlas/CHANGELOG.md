# @r5n/atlas

## ✨ 0.14.0 (2027-01-02)

### 🪨 Features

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

### 🪨 Bug fixes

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

### 🪨 Performance

- [`c042133`](https://github.com/r5n-labs/clis/commit/c042133) perf: build the released programs for speed instead of the smallest size (#347)
  <details>
  <summary>Details</summary>

  `--opt s` in the place of `--opt z` plans an argus review in a fifth less
  processor time and answers `ari next` on a large memory in 0.10 s instead of
  0.13 s. Start-up stays at 2.5 ms. The programs grow by about a third, so
  sisyphus gets a budget of 4 MB; `--opt 3` gains little more.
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

## ✨ 0.13.0 (2027-01-01)

### 🪨 Features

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

### 🪨 Bug fixes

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

### 🪨 Performance

- [`c042133`](https://github.com/r5n-labs/clis/commit/c042133) perf: build the released programs for speed instead of the smallest size (#347)
  <details>
  <summary>Details</summary>

  `--opt s` in the place of `--opt z` plans an argus review in a fifth less
  processor time and answers `ari next` on a large memory in 0.10 s instead of
  0.13 s. Start-up stays at 2.5 ms. The programs grow by about a third, so
  sisyphus gets a budget of 4 MB; `--opt 3` gains little more.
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

## 🐛 0.12.1 (2027-01-01)

### 🪨 Build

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

## ✨ 0.12.0 (2027-01-01)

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

### 🪨 Bug fixes

- [`33e5e7f`](https://github.com/r5n-labs/clis/commit/33e5e7f) fix: start the platform package of the launcher's own version (#327)
  <details>
  <summary>Details</summary>

  Since the launchers start no other program where npm and Bun put the
  packages, they look for the platform package beside their own first and
  in their own `node_modules` second. Node looks the other way round, and
  so does the slower search of the same launchers.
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

## 🐛 0.11.3 (2026-12-29)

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

## 🐛 0.11.2 (2026-12-28)

### 🪨 Refactoring

- [`9848968`](https://github.com/r5n-labs/clis/commit/9848968) refactor: move the packages to pkg and what they share beside it (#284)

## 🐛 0.11.1 (2026-12-28)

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

## ✨ 0.11.0 (2026-12-28)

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

## 🐛 0.10.2 (2026-12-27)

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

## 🐛 0.10.1 (2026-12-26)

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

## ✨ 0.10.0 (2026-12-26)

### 🪨 Features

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

## 🐛 0.9.1 (2026-12-25)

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

## 📦 0.8.3 (2026-12-23)

### Dependency updates
- `@r5n/cli-core` 0.8.1 → 0.8.2
- `@r5n/tools` 0.7.0 → 0.8.0

## 🐛 0.8.2 (2026-12-23)

### 🪨 Bug fixes

- [`636e411`](https://github.com/r5n-labs/clis/commit/636e411) fix: close the races and crash windows found by TLA+ model checking (#200)
  <details>
  <summary>Details</summary>

  Model checking the CLIs with TLA+ found 17 races and crash windows across core, sisyphus, hydra, atlas, argus and ariadne. Each fix carries a regression test that fails on the previous behaviour.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.8.0 → 0.8.1
- `@r5n/tools` 0.6.0 → 0.7.0

## 🐛 0.8.1 (2026-12-10)

### 🪨 Bug fixes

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

## ✨ 0.8.0 (2026-12-10)

### 🪨 feat(atlas): merge the profiles commands, export to stdout with --out - and suggest the next command in help

<details>
<summary>Description</summary>

  Atlas help now reads the configs it would use and suggests up to three likely commands for the current directory (atlas init without a config, atlas run <command> once default profiles exist), in text help under Suggested: and in atlas --help --json as suggestions; it never reads env or secret files. An export with no profile to apply now fails instead of writing an empty .env, and expected failures carry specific error tags. Behaviour change: atlas profiles list is now atlas profiles and atlas profiles show <name> is now atlas profiles <name>; the old forms exit 2 with _tag RetiredCommand and name the replacement, and the JSON documents are unchanged. atlas export --stdout is removed: use atlas export --out - (an unknown --stdout exits 2). atlas export --out=- used to write a file named -, and now prints the body to stdout; write that file with --out ./-. atlas init --force is removed: delete .atlas/config.json (or ~/.atlas/config.json) and run atlas init again; the refusal names the file. atlas export with no profile to apply now exits 1 with _tag AtlasNothingToExport instead of writing an empty file. atlas init below a directory that already holds a project Atlas config (not the global ~/.atlas/config.json) still writes its config and exits 0, and now warns on stderr that the ancestor's profiles are hidden from there down. Failures that used _tag Exit for an unknown profile, an inheritance cycle, an invalid config, an output that is not a regular file or an existing output now use AtlasUnknownProfile, AtlasProfileCycle, AtlasInvalidConfig, AtlasOutputNotFile and AtlasOutputExists with unchanged messages, and filesystem failures of init and export change from _tag Error with a raw message naming a temporary file to AtlasWriteFailed naming the requested path, with the original error as the cause. A lone - after any option that takes a value is now that value, so atlas run -p - and atlas export -p - exit 1 with AtlasUnknownProfile instead of exit 2, and --cwd - names a directory called -.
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

## 📦 0.7.7 (2026-12-05)

### Dependency updates
- `@r5n/cli-core` 0.7.6 → 0.7.7
- `@r5n/tools` 0.5.5 → 0.5.6

## 🐛 0.7.6 (2026-12-05)

### 🪨 Build

- [`a531269`](https://github.com/r5n-labs/clis/commit/a531269) build(tools): update the launcher line of every CLI (#150)
  <details>
  <summary>Details</summary>

  Every published CLI starts through the same launcher line. It already names the Bun config file; name the environment file the same way, check the built launchers on Linux and state the oldest Bun release argus runs on.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.7.5 → 0.7.6
- `@r5n/tools` 0.5.4 → 0.5.5

## 🐛 0.7.5 (2026-12-05)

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

### Dependency updates
- `@r5n/cli-core` 0.7.4 → 0.7.5
- `@r5n/tools` 0.5.3 → 0.5.4

## 📦 0.7.4 (2026-12-03)

### Dependency updates
- `@r5n/cli-core` 0.7.3 → 0.7.4
- `@r5n/tools` 0.5.2 → 0.5.3

## 🐛 0.7.3 (2026-12-03)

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

### Dependency updates
- `@r5n/cli-core` 0.7.2 → 0.7.3
- `@r5n/tools` 0.5.1 → 0.5.2

## 📦 0.7.2 (2026-12-03)

### Dependency updates
- `@r5n/cli-core` 0.7.1 → 0.7.2
- `@r5n/tools` 0.5.0 → 0.5.1

## 📦 0.7.1 (2026-12-01)

### Dependency updates
- `@r5n/cli-core` 0.7.0 → 0.7.1
- `@r5n/tools` 0.4.0 → 0.5.0

## ✨ 0.7.0 (2026-12-01)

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

## 📦 0.6.6 (2026-11-30)

### Dependency updates
- `@r5n/cli-core` 0.6.0 → 0.6.1
- `@r5n/hydra` 0.13.0 → 1.0.0

## 📦 0.6.5 (2026-11-29)

### Dependency updates
- `@r5n/cli-core` 0.5.1 → 0.6.0
- `@r5n/hydra` 0.12.0 → 0.13.0

## 🐛 0.6.4 (2026-10-05)

### 🪨 Bug fixes

- [`1ebb6e9`](https://github.com/r5n-labs/clis/commit/1ebb6e9) fix(atlas): resolve the home directory when it is used
  <details>
  <summary>Details</summary>

  Bun caches os.homedir() at startup, so Atlas ignored a HOME changed later in
  the process and its in-process tests read the developer's real global config.
  Resolve HOME at call time like Node's homedir, and give every Atlas command
  test, in process or spawned, its own temporary home.
  </details>

### 🪨 Refactoring

- [`9c9c22a`](https://github.com/r5n-labs/clis/commit/9c9c22a) refactor(atlas): validate options with the core helper
  <details>
  <summary>Details</summary>

  Atlas reimplemented validateKnownArgs from @r5n/cli-core. Use the shared helper
  so unknown options are reported the same way as in the other CLIs.
  </details>
- [`6c9b399`](https://github.com/r5n-labs/clis/commit/6c9b399) refactor(atlas): test config discovery and blank options at the boundary
  <details>
  <summary>Details</summary>

  Test discovery through loadAtlasConfig so discoverAtlasConfig no longer needs
  an export, delete a test that only exercised a local helper, and move the
  blank --cwd and --profile CLI cases into the validation table with their
  messages, since the old exit-code check passed for an unrelated reason.
  </details>

### 🪨 Chores

- [`0d7e2ce`](https://github.com/r5n-labs/clis/commit/0d7e2ce) chore: align Bun pins with the runner's Bun 1.4.2
  <details>
  <summary>Details</summary>

  The self-hosted runner now provides Bun 1.4.2, which the release workflow
  uses directly. Pin CI, packageManager and @types/bun to the same version so
  tests, builds and releases run on one runtime.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.5.0 → 0.5.1
- `@r5n/tools` 0.3.0 → 0.3.1
- `@r5n/argus` 0.3.3 → 0.3.4
- `@r5n/hydra` 0.11.2 → 0.11.3
- `@r5n/sisyphus` 0.13.0 → 0.13.1

## 🐛 0.6.3 (2026-10-04)

### 🪨 Publish the redesigned logos

<details>
<summary>Description</summary>

  The previous patch was tagged in git but never reached npm because trusted publishing was not yet configured for Argus and Atlas.
</details>

## 🐛 0.6.2 (2026-10-04)

### 🪨 Documentation

- [`cee4b11`](https://github.com/r5n-labs/clis/commit/cee4b11) docs: redesign CLI logos as geometric marks
  <details>
  <summary>Details</summary>

  Replace the uneven silhouettes with one family of bold, minimal marks that
  share a palette and a single terracotta accent, so every logo stays legible
  at README and favicon sizes. Drop the unused Sisyphus PNG because only the
  SVG logos are referenced.
  </details>

## 🐛 0.6.1 (2026-10-03)

### 🪨 Chores

- [`7f3d092`](https://github.com/r5n-labs/clis/commit/7f3d092) chore: enable public Argus and Atlas releases (#45)
  <details>
  <summary>Details</summary>

  Remove the private flags from Argus and Atlas so Sisyphus can publish both bundled CLIs. Declare Argus's public registry and repository metadata, and include the complete repository licence in Atlas's archive.
  
  Document global installation and installed commands, with npm-compatible guide links and separate source development instructions.
  </details>

## ✨ 0.6.0 (2026-10-03)

### 🪨 Features

- [`6559a38`](https://github.com/r5n-labs/clis/commit/6559a38) feat(argus): support Cloudflare models and refresh CLI guides (#44)
  <details>
  <summary>Details</summary>

  Allow Argus to use Cloudflare Clef and Clef Flash through a shared evaluator, with provider-aware limits, canonical model identities and saved-response recovery.
  
  Make the CLI entry points easier to read with concise READMEs, linked reference guides and recognisable mythological logos for Sisyphus, Hydra, Atlas and Argus.
  
  Install the repository-local test-audit skill, repair recovery coverage to exercise real interrupted runs and remove a duplicate validation case.
  </details>

## ✨ 0.5.0 (2026-10-03)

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

## 🐛 0.4.2 (2026-09-16)

### 🪨 Bug fixes

- [`d0892b1`](https://github.com/r5n-labs/clis/commit/d0892b1) fix(atlas): validate command inputs and write private files atomically
  <details>
  <summary>Details</summary>

  Reject misspelled options and malformed profile references before selecting defaults or writing files. Preserve existing files on failed writes, report configuration errors consistently in JSON mode, and distinguish missing commands from invalid working directories.
  </details>

### Dependency updates
- `@r5n/tools` 0.2.1 → 0.2.2

## 🐛 0.4.1 (2026-08-03)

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

## ✨ 0.4.0 (2026-07-28)

### 🪨 feat: harden profile and release workflows

<details>
<summary>Description</summary>

  Release commits now require a valid commit.email whenever commit.author is set; rolls fail early with 'Invalid release commit author' instead of git's pattern-search fallback. Configs written by older 'sis init' inherit the default email automatically; set both keys, or clear both, to control the release identity.
</details>

## ✨ 0.3.0 (2026-07-20)

### 🪨 Features

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`9079453`](https://github.com/r5n-labs/clis/commit/9079453) chore: restore manifest formatting and sync lockfile after release
- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

### Dependency updates
- `@r5n/sisyphus` 0.7.0 → 0.8.0
- `@r5n/tools` 0.1.0 → 0.2.0
- `@r5n/hydra` 0.8.0 → 0.9.0

## ✨ 0.2.0 (2026-07-20)

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

### 🪨 Features

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup

### Dependency updates
- `@r5n/tools` 0.0.2 → 0.1.0
- `@r5n/sisyphus` 0.6.0 → 0.7.0
- `@r5n/hydra` 0.7.0 → 0.8.0

## 🐛 0.1.2 (2026-07-19)

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

## 🐛 0.1.1 (2026-07-19)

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

- [`b1cd013`](https://github.com/r5n-labs/clis/commit/b1cd013) :tada

### Dependency updates
- `@r5n/cli-core` 0.2.0 → 0.2.1
- `@r5n/sisyphus` 0.5.0 → 0.5.1
- `@r5n/tools` 0.0.0 → 0.0.1
