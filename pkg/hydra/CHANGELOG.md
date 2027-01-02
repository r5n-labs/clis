# @r5n/hydra

## ✨ 3.4.0 (2027-01-02)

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

## ✨ 3.3.0 (2027-01-01)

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

## ✨ 3.2.0 (2027-01-01)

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

### 🪨 Bug fixes

- [`33e5e7f`](https://github.com/r5n-labs/clis/commit/33e5e7f) fix: start the platform package of the launcher's own version (#327)
  <details>
  <summary>Details</summary>

  Since the launchers start no other program where npm and Bun put the
  packages, they look for the platform package beside their own first and
  in their own `node_modules` second. Node looks the other way round, and
  so does the slower search of the same launchers.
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

## 🐛 3.1.3 (2026-12-29)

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

## 🐛 3.1.2 (2026-12-28)

### 🪨 Refactoring

- [`9848968`](https://github.com/r5n-labs/clis/commit/9848968) refactor: move the packages to pkg and what they share beside it (#284)

## 🐛 3.1.1 (2026-12-28)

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

## ✨ 3.1.0 (2026-12-28)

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

### 🪨 Tests

- [`d5104ea`](https://github.com/r5n-labs/clis/commit/d5104ea) test(hydra): compare the whole log of the supervisor that takes over (#273)
  <details>
  <summary>Details</summary>

  The test of a killed supervisor failed once on Linux arm64 with nothing wrong in hydra. It searched the log of the next supervisor for `r-1`, the name of its runner, but the first line of that log names the home. A temporary directory is called `.blood-tmp-<process number>-<random number>`, both in base 36, so about one run in 136 has `r-1` in its path.
  
  - The test compares every line of the log now, and prints the log when it differs. One extra line about a runner still fails it.
  - The log of the supervisor before is removed first. Both write to one file, so a test could take the line of the old one for the start of the new one and send its signal too early.
  
  Brought about on purpose in a directory whose name holds `r-1`: the old check fails there exactly as in CI, and the new one passes. A slow `ps` and a clock that jumps ahead start no second runner. Only the test changes. All 12 `supervise:` tests pass here; the whole suite runs in CI.
  </details>

## 🐛 3.0.2 (2026-12-27)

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

## 🐛 3.0.1 (2026-12-26)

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

## 🚨 3.0.0 (2026-12-26)

### 🪨 Breaking changes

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

## 📦 2.1.4 (2026-12-25)

### Dependency updates
- `@r5n/cli-core` 0.8.3 → 0.8.4
- `@r5n/tools` 0.9.0 → 0.10.0

## 🐛 2.1.3 (2026-12-24)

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

### Dependency updates
- `@r5n/cli-core` 0.8.2 → 0.8.3
- `@r5n/tools` 0.8.0 → 0.9.0

## 📦 2.1.2 (2026-12-23)

### Dependency updates
- `@r5n/cli-core` 0.8.1 → 0.8.2
- `@r5n/tools` 0.7.0 → 0.8.0

## 🐛 2.1.1 (2026-12-23)

### 🪨 Bug fixes

- [`636e411`](https://github.com/r5n-labs/clis/commit/636e411) fix: close the races and crash windows found by TLA+ model checking (#200)
  <details>
  <summary>Details</summary>

  Model checking the CLIs with TLA+ found 17 races and crash windows across core, sisyphus, hydra, atlas, argus and ariadne. Each fix carries a regression test that fails on the previous behaviour.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.8.0 → 0.8.1
- `@r5n/tools` 0.6.0 → 0.7.0

## ✨ 2.1.0 (2026-12-10)

### 🪨 feat(hydra): merge commands, tier the help and suggest next commands

<details>
<summary>Description</summary>

  Hydra's command surface shrinks to thirteen commands in three tiers: help lists init, start, stop, status and logs first, the rest under More commands, and hides the internal supervise until hydra help --all. Bare hydra and hydra --help suggest up to three next commands, read from the files in the home without contacting GitHub or running another program. Behaviour change: hydra create is now hydra start --create [--count n], which also starts the runners; hydra reconcile is now hydra cleanup --registrations, where --dry-run --yes runs as a dry run and exits 0 instead of exiting 2; hydra service status is bare hydra service; hydra service print is hydra service install --dry-run; hydra profile list, hydra profile default and hydra profile remove are hydra profile, hydra profile <name> --default and hydra profile <name> --remove; hydra alerts set and hydra alerts test are hydra alerts <discord|command> and hydra alerts --test. Each removed form exits 2 with RetiredCommand and names its replacement. Behaviour change: hydra init without --profile names the new profile main instead of default, so hydra init <url> --force now writes or overwrites main and leaves a default profile unchanged; init refuses the profile names list, remove and default. Behaviour change: hydra logs --open and hydra alerts test --burst are gone, and a config.json with the provider gitlab or the os windows fails to load. Behaviour change: hydra stop records a runner that is still stopping as stopped and exits 1 with RunnerStillStopping, and hydra service uninstall exits 1 with ServiceCommandFailed when systemctl disable --now or daemon-reload fails. A runner id given twice is acted on once. supervise keeps its name and flags, so installed services keep working. The bundle size cap (MAX_CLI_SIZE_KB) rises from 200 KB to 212 KB.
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

## 🐛 2.0.1 (2026-12-07)

### 🪨 Documentation

- [`53c9d23`](https://github.com/r5n-labs/clis/commit/53c9d23) docs(hydra): drop the removed legacy namespace from the schema descriptions (#163)
  <details>
  <summary>Details</summary>

  schema.json ships in the package and editors show its descriptions, but eight of them still named hydra legacy commands. Only descriptions change; no key or type does.
  </details>

## 🚨 2.0.0 (2026-12-07)

### 🪨 Breaking changes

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

## 🐛 1.1.7 (2026-12-05)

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

### Dependency updates
- `@r5n/cli-core` 0.7.6 → 0.7.7
- `@r5n/tools` 0.5.5 → 0.5.6

## 🐛 1.1.6 (2026-12-05)

### 🪨 Update the launcher line that starts the CLI



### Dependency updates
- `@r5n/cli-core` 0.7.5 → 0.7.6
- `@r5n/tools` 0.5.4 → 0.5.5

## 🐛 1.1.5 (2026-12-05)

### 🪨 Refactoring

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

## 🐛 1.1.4 (2026-12-03)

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

## 🐛 1.1.3 (2026-12-03)

### 🪨 Refactoring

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

### Dependency updates
- `@r5n/cli-core` 0.7.2 → 0.7.3
- `@r5n/tools` 0.5.1 → 0.5.2

## 🐛 1.1.2 (2026-12-03)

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

### Dependency updates
- `@r5n/cli-core` 0.7.1 → 0.7.2
- `@r5n/tools` 0.5.0 → 0.5.1

## 📦 1.1.1 (2026-12-01)

### Dependency updates
- `@r5n/cli-core` 0.7.0 → 0.7.1
- `@r5n/tools` 0.4.0 → 0.5.0

## ✨ 1.1.0 (2026-12-01)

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

## 🚨 1.0.0 (2026-11-30)

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 CI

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Features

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

### 🪨 Documentation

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

### 🪨 Breaking changes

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

### 🪨 Bug fixes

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
