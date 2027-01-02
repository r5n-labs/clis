# @r5n/ariadne

## ✨ 0.25.0 (2027-01-02)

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

## ✨ 0.24.0 (2027-01-01)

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

## 🐛 0.23.1 (2027-01-01)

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

## ✨ 0.23.0 (2027-01-01)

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

### 🪨 Bug fixes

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

### 🪨 Tests

- [`5bf41d2`](https://github.com/r5n-labs/clis/commit/5bf41d2) test(ariadne): stop two tests from failing by chance (#330)
  <details>
  <summary>Details</summary>

  Two tests of Ariadne failed now and then on Linux, most recently in the
  checks of #321 and #325. Both compare what ari does with the recordings
  of the TypeScript version, and both depended on chance. Only the tests
  change.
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

## ✨ 0.22.0 (2026-12-30)

### 🪨 Features

- [`4210296`](https://github.com/r5n-labs/clis/commit/4210296) feat(ariadne): tell when knowledge may be outdated, and which changed lines no check notices (#297)

## ✨ 0.21.0 (2026-12-29)

### 🪨 Features

- [`573ca98`](https://github.com/r5n-labs/clis/commit/573ca98) feat(ariadne): remove merged tasks and repeated knowledge with ari compact (#295)
  <details>
  <summary>Details</summary>

  * feat(ariadne): remove merged tasks and repeated knowledge with ari compact
  
  * fix(ariadne): keep both notes with an option of its own and link versions on request
  
  * test(ariadne): leave --keep-both out of the TypeScript comparisons
  
  * test(ariadne): wait until the killed agent group is gone
  </details>

## 🐛 0.20.1 (2026-12-29)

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

## ✨ 0.20.0 (2026-12-29)

### 🪨 Features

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

## 🐛 0.19.3 (2026-12-28)

### 🪨 Refactoring

- [`9848968`](https://github.com/r5n-labs/clis/commit/9848968) refactor: move the packages to pkg and what they share beside it (#284)

## 🐛 0.19.2 (2026-12-28)

### 🪨 Performance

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

## 🐛 0.19.1 (2026-12-28)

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

### 🪨 Tests

- [`10c14b8`](https://github.com/r5n-labs/clis/commit/10c14b8) test(ariadne): keep the real records that two tests read as a fixture (#280)
  <details>
  <summary>Details</summary>

  Two tests of ariadne compared the real task records in this repository's `.ari/` with what the TypeScript version read in them. #279 removed `.ari/`, so both fail on `develop`.
  
  - `ariadne/fixtures/records.tar.xz` (710 KB) holds the 471 records, contracts and notes that the recording knows. The tests unpack it into a temporary directory.
  - The comparison is stricter: every file must have an answer in the recording. Files that it did not know used to be passed over.
  
  Both tests pass on macOS, and the first fails when one byte of one file changes.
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

## ✨ 0.19.0 (2026-12-28)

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

## 🐛 0.18.2 (2026-12-27)

### 🪨 Build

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

### Dependency updates
- `@r5n/cli-core` 0.8.7 → 0.8.8
- `@r5n/tools` 0.13.0 → 0.14.0

## 🐛 0.18.1 (2026-12-27)

### 🪨 Bug fixes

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

### Dependency updates
- `@r5n/cli-core` 0.8.6 → 0.8.7
- `@r5n/tools` 0.12.0 → 0.13.0

## ✨ 0.18.0 (2026-12-26)

### 🪨 Features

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

### Dependency updates
- `@r5n/cli-core` 0.8.5 → 0.8.6
- `@r5n/tools` 0.11.0 → 0.12.0

## 📦 0.17.1 (2026-12-26)

### Dependency updates
- `@r5n/cli-core` 0.8.4 → 0.8.5
- `@r5n/tools` 0.10.0 → 0.11.0

## ✨ 0.17.0 (2026-12-25)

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

### 🪨 Bug fixes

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

### 🪨 Documentation

- [`f61303f`](https://github.com/r5n-labs/clis/commit/f61303f) docs(ariadne): say that revoking trust asks a y/N question (#237)
  <details>
  <summary>Details</summary>

  SECURITY.md and the README still told a person to type `revoke`, which
  0.15.0 replaced by a y/N question: typing the word cancels and keeps the
  trust record, so a reader of the security policy would not have revoked
  anything. The review of the finished task found both sentences.
  
  Close the task that introduced the question.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.8.3 → 0.8.4
- `@r5n/tools` 0.9.0 → 0.10.0

## ✨ 0.16.0 (2026-12-24)

### 🪨 Features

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

### 🪨 Bug fixes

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

## ✨ 0.15.0 (2026-12-24)

### 🪨 Breaking changes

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

### 🪨 Features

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

### 🪨 Bug fixes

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

### 🪨 Tests

- [`a198a4f`](https://github.com/r5n-labs/clis/commit/a198a4f) test(ariadne): publish the copied lease by rename in the takeover test (#231)
  <details>
  <summary>Details</summary>

  The agent of the takeover test copied the lease with cp, and the test read
  the copy as soon as the file existed. cp creates its target empty and
  fills it afterwards, so under load the test read an empty file and failed
  with "JSON Parse error: Unexpected EOF". The agent now copies to another
  name and renames, so the file that the test waits for is always complete.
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

### Dependency updates
- `@r5n/cli-core` 0.8.2 → 0.8.3
- `@r5n/tools` 0.8.0 → 0.9.0

## ✨ 0.14.0 (2026-12-23)

### 🪨 Features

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

### Dependency updates
- `@r5n/cli-core` 0.8.1 → 0.8.2
- `@r5n/tools` 0.7.0 → 0.8.0

## ✨ 0.13.0 (2026-12-23)

### 🪨 Tests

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

### 🪨 Features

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

### 🪨 Bug fixes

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
- [`636e411`](https://github.com/r5n-labs/clis/commit/636e411) fix: close the races and crash windows found by TLA+ model checking (#200)
  <details>
  <summary>Details</summary>

  Model checking the CLIs with TLA+ found 17 races and crash windows across core, sisyphus, hydra, atlas, argus and ariadne. Each fix carries a regression test that fails on the previous behaviour.
  </details>

### 🪨 Build

- [`38d1392`](https://github.com/r5n-labs/clis/commit/38d1392) build: raise the ariadne and sisyphus size budgets (#205)
  <details>
  <summary>Details</summary>

  #202 and #203 each built within ariadne's 800 KB budget, but together they
  bring the bundle to 800.67 KB, so the Build job on develop fails. The
  stale-release fix in sisyphus adds about 7 KB to a 299.40 KB bundle with a
  300 KB budget. Raise ariadne to 820 KB and sisyphus to 315 KB, which leaves
  room for these changes while keeping growth visible.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.8.0 → 0.8.1
- `@r5n/tools` 0.6.0 → 0.7.0

## 🐛 0.12.1 (2026-12-21)

### 🪨 Tests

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

## ✨ 0.12.0 (2026-12-20)

### 🪨 Features

- [`20c7bf5`](https://github.com/r5n-labs/clis/commit/20c7bf5) feat(ariadne): read notes from files, set run setup on install and rerun vanished turns (#192)
  <details>
  <summary>Details</summary>

  ari note took its text only from its arguments, ari install could not write run.setup, and ari uninstall --skills reported one row per agent and removed files through links. ari note now reads --file or --stdin under the same guards as argument text; ari install --run-setup writes run.setup without a shell and never carries trust over; uninstall works per skill directory and never through a link; and ari install warns about an untracked hooks file.
  
  Unattended runs settled a turn whose agent group vanished from the tree it left, so they could integrate a task no agent had finished, and nothing bounded a run that died in every turn. A vanished turn is now resumed with one interrupted turn, a handled interrupt is recorded in the lease, and a task whose driving run keeps dying is blocked after 2 deaths or 3 handled stops in a row. Leases can hold interrupted and interruptedRuns, which ari 0.11 and earlier reject.
  </details>

### 🪨 Bug fixes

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

### 🪨 Tests

- [`e5b5c8a`](https://github.com/r5n-labs/clis/commit/e5b5c8a) test(ariadne): stop the local host checks matching commit hashes (#193)
  <details>
  <summary>Details</summary>

  Four privacy tests asserted that a task record does not contain "db7", the first label of the local host db7.corp.internal. The record also holds random hex hashes, so any that contained "db7" failed the test, about one run in a hundred. The tests now match db7 as a whole word, which no hex hash can do and every leak of the host still does.
  </details>

## ✨ 0.11.0 (2026-12-19)

### 🪨 Features

- [`be9eb6a`](https://github.com/r5n-labs/clis/commit/be9eb6a) feat(ariadne): make verify trust git history and sign people's decisions (#190)
  <details>
  <summary>Details</summary>

  ari verify takes its authority from git history rather than the task record: it proves each task's base, recomputes every gate git can prove (designs, criteria, regression and trusted command gates, people's approvals against the configuration in force) and lists what it takes on trust; it checks paths under .ari that are neither ari's state nor its configuration and, with requireTask, every commit outside a task. A person confirms each decision at a terminal by typing the task id, and decisions can be signed with SSH keys (ari install --signing, reported by ari doctor) that CI verifies. Raises the ariadne bundle budget to 800 KB.
  </details>

### 🪨 Bug fixes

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

## ✨ 0.10.0 (2026-12-11)

### 🪨 Features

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

### 🪨 Bug fixes

- [`4ea9836`](https://github.com/r5n-labs/clis/commit/4ea9836) fix(ariadne): listen for interrupts before an agent starts (#185)
  <details>
  <summary>Details</summary>

  Register the interrupt cleanup before an agent is spawned, so a signal in that window still stops the agent; wait for a killed agent group to be reaped in the worker crash test; report the signal and stderr when the SIGTERM test for 'ari run' does not see exit 143.
  </details>

## 🐛 0.9.1 (2026-12-10)

### 🪨 Bug fixes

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

## ✨ 0.9.0 (2026-12-10)

### 🪨 feat(ariadne): import Claude Code auto memory with memory --import and keep private facts in local knowledge

<details>
<summary>Description</summary>

  ari memory --import lists the files of Claude Code's auto memory for this repository as candidates, with hashes, statuses, suggested kinds and tiers and privacy flags; ari memory --import --apply <file> checks a proposal whole and writes its entries, citing claude-memory:<sha256>, and ari memory --import --undo removes what one import created. ari note --local writes local knowledge under the git common directory, which every worktree of the clone shares and git never tracks; ari memory lists, searches, shows, archives and unarchives it with a marker, and ari doctor checks it. While Claude Code's auto memory is off and its project directory holds pending files, the session start adds an Import: part outside an unattended run, bare ari suggests ari memory --import, ari install names it first under next and ari doctor warns. Imported text is fenced in the context pack and ari memory <id> and quoted in a code span in the brief. Behaviour change: ari note, ari note --global and sleep proposals refuse a text that repeats an active local entry. Behaviour change: the design gate fails a design that cites a local entry or repeats its text, and the design template's Context instruction asks for committed entries only. Behaviour change: the fourth session-start memory line and the AGENTS.md block's privacy sentence now send private host names and personal data to ari note --local, so bare ari suggests ari install until an older block is refreshed.
</details>

### 🪨 feat(ariadne): settle run outcomes so waiting for a person or a missing verdict spends no attempt

<details>
<summary>Description</summary>

  Behaviour change: ari done reports the outcome waiting, with exit 1 and no attempt spent, where it reported failed for a missing or stale approval (or a review that falls back to one); the result is kept in lastFailure and ari next prints the new action wait, which session start shows as a Wait: line, the suggestions as 'ari approve <id>' and the stop hook allows. Behaviour change: a review agent that times out, exits non-zero, prints no valid answer, changes its copy or sees the tree change gives no verdict; ari done then reports unavailable and records nothing, and the review gate's summary says that the agent gave no verdict. Review agents may answer the new verdict escalate with a question, which blocks the task with 'The reviewer asks: <question>' without an attempt, and the review prompt now carries the people's answers to the task's earlier blocks. An unchanged tree keeps its verdict: after a fail verdict, ari done and ari check reuse the stored result instead of starting the reviewer again. Behaviour change: ari run settles an approved stage without a turn, ends waiting with no turn while a stage waits or the contract changed after it was frozen (instead of failing with an error), bounds every turn with the agent's timeoutSeconds or the new run.turnTimeoutSeconds, settles a timed-out turn only when that spends no attempt, retries silent turns and missing verdicts run.retries times after run.retryDelaySeconds, ends unavailable after that, and stops each task agent's process group after its turn, background processes included. Its report gains settles, and each turn gains startedAt, durationMs, ended and settled. Task agents see ARI_RUN; while it is set, ari approve, ari memory --restore, ari uninstall and ari run refuse with the tag InsideRun, a note records by run and never re-opens a waiting stage, and session start prints the unattended rules. The optional run configuration key (turnTimeoutSeconds, retries, retryDelaySeconds) is not written by ari install and is outside the frozen gates and the trust digest; an older ari rejects a configuration that holds it, and a task record with a note that an agent wrote during a run (by run), so upgrade every copy of ari that reads the repository, CI included, before the first ari run.
</details>

### 🪨 feat(ariadne): add the run queue: ari run --all takes every ready task through its own worktree and integration branch

<details>
<summary>Description</summary>

  ari run --all takes every ready task committed on the integration branch (run.branch, default ari/integration) through its own worktree under .ari-worktrees/<id> on the branch ari/task/<id>, commits it with the user's hooks, rebases it, verifies it again on the combined tree and moves the integration branch forward by compare-and-swap; it never pushes, fetches or changes the launch checkout. ari run --report prints the newest report, live while a run is going, and the text report leads with what each waiting task needs: cd into the task worktree, then approve. New optional run keys: run.branch, run.worktrees, run.copy (ignored files copied into each worktree) and run.setup (commands run in each new worktree, part of the trust digest only when non-empty). A task whose turn timed out or crashed ends unavailable and the queue goes on; after two runs in a row ari blocks it with a question that names the cause and its log, and the queue stops only when the agent cannot start or two tasks end unavailable in one run. A crashed run is recovered by the next one, which stops only the agent processes it can prove it started. Behaviour change: ari next no longer offers a task that a run's lease holds or that is done on the unmerged integration branch, and ari task <id> --start and ari run --task <id> refuse such a task with TaskHeldElsewhere or TaskDoneOnBranch. Behaviour change: ari approve <id>, --answer and --contract refuse with TaskHeldElsewhere outside the worktree that holds the task. Behaviour change: ari scope --staged accepts ari's own commit of a done task without an active task. Behaviour change: the automatic sleep pass no longer runs while ARI_RUN is set, so run ari memory --sleep after integrating. ari task --new and --ready now say to commit the task files so that a run sees them, and bare ari suggests ari run --report while the last run waits for a person.
</details>

### 🪨 feat(ariadne): add the memory browser and task notes with memory --browse and memory --notes

<details>
<summary>Description</summary>

  ari memory --browse opens an interactive browser in a terminal over the committed and local knowledge entries (rules first, filtered by kind, status, tier, task and paths), a search, every task with its notes and answers, and this worktree's snapshots; it archives and unarchives as the commands do, asks before it archives a constraint or decision, and never offers a snapshot restore. ari memory --notes lists every task with counts of its notes, answers and entries, and ari memory --notes <task> shows a task's notes with their indexes, its questions and answers, the entries it produced and used, and its snapshots. --kind, --task, --path and --tier filter ari memory and ari memory --search; --task also keeps its meaning with --snapshot and --snapshots. On a terminal, bare ari memory points to the browser with one stderr line. Behaviour change: the text output of every ari memory mode (the list, ari memory <id>, --search, --notes, --snapshot, --snapshots, --snapshots <id>, --restore, --sleep and --import) and of ari context writes control and format characters as \uXXXX escapes, and the list and search lines mark entries with an import source as (imported); JSON output is unchanged.
</details>

### 🪨 feat(ariadne): add the run ledger: every agent process of a run is recorded with its log, usage and totals

<details>
<summary>Description</summary>

  Every ari run records each task and review agent process in <git-common-dir>/ari/run/turns/<run>.jsonl (a launch line, an exit line with its exit code, duration, signal and timeout, and a settled line per settle) and writes each process's output to run/logs/<run>/<task>-<n>.log or <task>-<n>-review.log. The report of ari run --all carries turnCount, durationMs, tokens, costUsd, usageTurns, tail and interruptedLog per task, and its text form prints them. The new optional key run.usage names a parser (claude-json, claude-stream-json, codex-jsonl, gemini-json or gemini-stream-json) that reads tokens and cost from a task agent's own output; it needs no trust and no contract acceptance, and an older ari rejects a configuration that holds it. ari doctor adds the checks run lock, run leases, run worktrees, run agent groups, run branch and run setup once run state exists; they only warn. Behaviour change: every ari run writes a turns file and logs under run/, kept for the newest 20 runs. Behaviour change: agents see pipes instead of the terminal; ari forwards their output as before and, in JSON mode, to stderr. Behaviour change: reading an agent's output stops 5 seconds after its process group ended, also for a person's ari review. Behaviour change: inside a run, ari done, ari check and ari review append their review agents to the run's turns file. The report files of ari run --all have mode 0600 in a directory of mode 0700.
</details>

### 🪨 feat(ariadne): run independent tasks at once with parallel run workers (ari run --all --workers)

<details>
<summary>Description</summary>

  ari run --all --workers <n> and the new optional key run.workers (a whole number from 1 to 8, default 1) run up to n tasks at once, each in a child process of the same ari that runs ari run --task <id> --json in the task's worktree. Two tasks run at once only when the static prefixes of their scope and lock globs do not meet, and conflicting tasks start in queue order; the supervisor alone integrates, one task at a time, and a task that finishes after another was integrated is rebased onto it and checked again. Each child's stderr goes to <git-common-dir>/ari/run/workers/<run>/<id>.log and its report to <id>.json beside it, mode 0600 and pruned with the run ledger's files; the supervisor's stderr gets one line per task start and end. The report names workers and, per task, worker with the log, result and exit code. SIGINT, SIGTERM and SIGHUP stop every child within a 15-second grace before the run ends interrupted; a child that dies leaves its task skipped with a reason that names its log; a supervisor that dies leaves its children working, and the next run adopts them. run.workers needs no trust and no contract acceptance, and an older ari rejects a configuration that holds it. An ari run --all started while another live process owns a task's lease adopts that task (recovered kind adopted), starts no agent for it and integrates it once that process ends. The recovery of ari run --all writes itself as the owner of every lease whose owner is dead, so ari run in such a worktree exits 1 with RunInProgress while that run lives. ari run without --all in a task worktree whose lease names a dead run takes the lease over, stops an agent group left there that it can prove it started and resumes the task; there ari run --task with another task exits 1 with RunInTaskWorktree.
</details>

### 🪨 Features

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

### 🪨 Other changes

- [`dbe3048`](https://github.com/r5n-labs/clis/commit/dbe3048) Revert "chore(release): @r5n/ariadne@0.9.0 (#168)" (#170)
  <details>
  <summary>Details</summary>

  This reverts commit 2a7367ff32f1d8d77090c00694b30e4aa3a0cc3c.
  </details>

## ✨ 0.8.0 (2026-12-10)

### 🪨 feat(argus): send Clef models to a self-hosted System One endpoint

<details>
<summary>Description</summary>

  CLEF_API_URL with CLEF_API_KEY moves clef, and CLEF_FLASH_API_URL with CLEF_FLASH_API_KEY moves clef-flash, from Cloudflare Workers AI to a self-hosted service that speaks the System One protocol and answers with the TypeSafe-shaped body. The variables are read from the environment only, follow the TYPESAFE_API_URL rules, and give the answers their own cache identity, so existing Workers AI caches stay valid. Each model reads only its own pair, so one host never receives another host's key. Ariadne passes the URL variables to every argus step and the keys to argus run only, and its trust prompt names them.
</details>

### 🪨 feat(ariadne): remove the MCP server and the skills, and switch off Claude Code auto memory

<details>
<summary>Description</summary>

  Behaviour change: ari mcp, ari skills and ari setup are retired and exit 2 with RetiredCommand and the way forward; the CLI covers every MCP tool with the same JSON document, and the hooks and the AGENTS.md block carry what the skills taught. Behaviour change: ari install no longer takes --mcp, --skills or --scope, and ari install --json drops the mcp and skill rows and gains memory rows and the legacy-integrations and agents-md-skipped warnings. Behaviour change: the session-start hook always prints the next action, four fixed rules and four memory lines after the context pack or brief, also when the brief is off or Ariadne's state cannot be read, and the pre-compact sleep pass only warns when it fails. Behaviour change: installing the Claude Code hooks adds "autoMemoryEnabled": false to .claude/settings.json, with a receipt, so ari is the agent's one memory; uninstall takes it out while it is still false. ari doctor, ari install and bare ari name what ari 0.7 left behind, and ari uninstall --mcp --skills removes it byte for byte.
</details>

### 🪨 feat(argus): fold the command surface into run, report, init and config

<details>
<summary>Description</summary>

  Behaviour change: argus check becomes argus run --dry-run with the same JSON document plus skipped; argus verify --import <file> becomes argus report verify <file>; report evidence and report batch fold into report show and report export <n>; report html and report create --html become report export --html; report create loses --llm and --summary; config show becomes argus config --json; config preset add, question add, edit and remove become config preset <names...> and config question <group> [id] [--file] [--remove]; config set needs both its key and its value; preset upgrade and the comments and tests presets are gone. Every removed path exits 2 with RetiredCommand and a hint that names its replacement. argus --help groups run and report before init and config and suggests the next command from local state. A file that a grammar cannot parse is listed in skipped instead of failing the plan, and config, init, transport and report failures keep their causes. report export --html saves the verdict template for every check, and its --json result names that template as verdictFile beside path instead of writing it to stderr. Ariadne starts argus run --dry-run and argus report verify, and warns when argus skipped a changed file. Upgrade argus and Ariadne together: an older Ariadne starts argus check, which argus 0.7 rejects with exit 2 and RetiredCommand, and this Ariadne fails against argus 0.6 on the unknown run --dry-run option.
</details>

### 🪨 feat(ariadne): merge the task and memory commands into ari task and ari memory

<details>
<summary>Description</summary>

  Behaviour change: Ariadne's top level shrinks to fifteen commands, with ari hook and ari scope as internal ones that help hides and installed hooks keep calling. ari task replaces new, list, show, ready, start and block: bare ari task lists, ari task <id> shows, and --new, --ready, --start (which readies a draft first) and --block choose the action. ari approve becomes the command for every decision that only a person makes, taking over resolve (--answer), amend (--contract --reason) and trust (--config with --yes or --revoke); --config --revoke now removes the record before it reads .ari/ and prints { action, environment, root }. ari memory replaces knowledge, sleep and snapshot with one mode flag (--search, --archive, --unarchive, --snapshot, --snapshots, --restore, --sleep), and ari verify --replay replaces replay. ari install absorbs ari init and the hooks group: a bare ari install without a terminal writes only .ari/config.json and the AGENTS.md block, --init is gone, --agent <names> --hooks and --git-hooks install or refresh hooks, and every install report gains agents and gitHooks, which replace hooks list and agents detect. Every removed path exits 2 with RetiredCommand and names its replacement. ari next --json now names ari task <id> --start, ari task --new and the answer form of ari approve. Bare ari and ari --help suggest up to three commands read from local files: what ari 0.7 left, the next step for the tasks here, then missing setup such as the AGENTS.md block, agent hooks, trust or Claude Code's auto memory. The before-shell hook denies every mode of ari approve, ari memory --restore and the people-only commands of older versions; the session-start rules and memory lines and the AGENTS.md block name the new commands, and agent-facing texts ask a person to accept a changed contract. ari hook no longer calls process.exit after a decision runs out of time: it stops the git processes it started and exits by itself. Text output says AGENTS.md block where it said ari block.
</details>

### 🪨 fix(ariadne): close the races and fail-open gaps that review confirmed

<details>
<summary>Description</summary>

  Behaviour change: ari run ends waiting, with exit 1 and no further agent turn, when only a person can pass the stage: every failing gate is an approval (or a review that falls back to one), or the contract or the gates changed after they were frozen. Its report gains reason (null when done, the question when blocked, what a person must do when waiting) and waitsFor (approval or contract). Behaviour change: ari run picks its task before it changes anything, refuses a blocked task that no worktree holds, checks the agent of every stage of the pack still ahead before it starts the task, finishes only the stage of the task it drives, and prints the warnings of the stages it finishes. Its prompt now says: under .ari/, edit only the task's design, and its contract only when the stage asks for it. Behaviour change: ari done and ari run keep a done result when the sleep pass after it fails: the failure becomes a warning, sleep is null and the exit code is 0. Behaviour change: ari verify runs the command that the contract declares under each recorded check or invariant name and no longer runs a command that only a record names. Behaviour change: ari scope --staged and ari verify pass with nothing to check in a checkout without .ari/, so the managed git hooks no longer block commits and pushes on branches from before ari was set up. New failure tags: FrozenGatesChanged for a contract or gates changed after they were frozen, TrustedCommandsChanged when the commands changed between showing them and trusting them (ari approve --config and the prompt before ari run or ari done now trust exactly what was shown), SleepInterrupted when a sleep pass or apply stops half way, and PromptTooLarge when an agent's prompt does not fit in one argument. ari task --start claims a task under a lock in the common git directory, so two worktrees can no longer hold one task. Records gain journalStats.foldedDigest, so a journal that outlives its fold is counted once. ari approve --answer writes its decision entry only together with the record and stores the answer note as promoted. Sleep passes and applies write their ledger entry before the change they record; notes, answers and applies choose knowledge ids under one lock; a pass that changed no knowledge entry no longer suggests --undo. The review prompt keeps within its 120 KB budget for large changes, an agent's {prompt} and {model} placeholders are replaced in one pass, ari's own writes during a review keep its verdict, and ari stops waiting for a reviewer's output a second after it exits. The before-shell hook asks about a redirection it cannot place; hook events other than permissions allow with a warning when they fail. ari install with an invalid configuration reports a failed configuration or routing row instead of stopping, ari uninstall drops receipts whose entries are gone, and ari doctor's hint for such a receipt is now the uninstall command. ari next gives a fix action for a held task whose contract or stage cannot be read.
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

## ✨ 0.7.0 (2026-12-07)

### 🪨 Features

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

## 🐛 0.6.5 (2026-12-06)

### 🪨 Bug fixes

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

## 🐛 0.6.4 (2026-12-05)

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

## 🐛 0.6.3 (2026-12-05)

### 🪨 Update the launcher line that starts the CLI



### Dependency updates
- `@r5n/cli-core` 0.7.5 → 0.7.6
- `@r5n/tools` 0.5.4 → 0.5.5

## 🐛 0.6.2 (2026-12-05)

### 🪨 Refactoring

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

## 🐛 0.6.1 (2026-12-03)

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

### Dependency updates
- `@r5n/cli-core` 0.7.3 → 0.7.4
- `@r5n/tools` 0.5.2 → 0.5.3

## ✨ 0.6.0 (2026-12-03)

### 🪨 Features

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

### 🪨 Refactoring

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

### Dependency updates
- `@r5n/cli-core` 0.7.2 → 0.7.3
- `@r5n/tools` 0.5.1 → 0.5.2

## 🐛 0.5.1 (2026-12-03)

### 🪨 Tests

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

### Dependency updates
- `@r5n/cli-core` 0.7.1 → 0.7.2
- `@r5n/tools` 0.5.0 → 0.5.1

## ✨ 0.5.0 (2026-12-02)

### 🪨 Features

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

## ✨ 0.4.0 (2026-12-02)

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

## ✨ 0.3.0 (2026-12-01)

### 🪨 Features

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

### Dependency updates
- `@r5n/cli-core` 0.7.0 → 0.7.1
- `@r5n/tools` 0.4.0 → 0.5.0

## ✨ 0.2.0 (2026-12-01)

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
