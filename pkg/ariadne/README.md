<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/assets/ariadne.svg" width="128" alt="Ariadne logo: a thread winding through a labyrinth to its centre">
</p>

# Ariadne

**Give coding agents a thread through every task.**

Ariadne (`ari`) gives each task a contract that says what "done" means, gates that the CLI evaluates itself, and a memory that stays small as the project grows. An agent never closes a task by describing it: `ari done` runs the contract's checks, compares the diff with the declared scope and records the evidence, and CI can verify that evidence later. It works with any agent that can run a shell command, and with people.

## Install

```sh
npm install -g @r5n/ariadne
```

The command is `ari`. It is one native executable that needs git, and `curl` only to look for a newer version.

| Platform | Needs |
| --- | --- |
| macOS arm64 (Apple silicon) | macOS 15 or later |
| Linux x64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04) or musl (Alpine 3.22); any x86-64 CPU |
| Linux arm64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04) or musl (Alpine 3.22); an Armv8.2 CPU with the dot product instructions, such as AWS Graviton2 or Raspberry Pi 5 |

There is no program for Windows or Intel Macs; [Upgrading](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/upgrading.md#platforms) names the last version that runs there. On Alpine, and on any Linux without glibc, a static program starts instead, which is slower at heavy work. A glibc older than 2.36 is not supported. If `ari` reports that its platform package is not installed, reinstall without `--no-optional` or `--omit=optional`.

## Quick start

Set ari up in a repository that has at least one commit, here a new one:

```sh
git init greeter && cd greeter
git commit --allow-empty -m "Start"
ari install
git add --all
git commit -m "Set up ari"
```

In a terminal, `ari install` finds the agents on your `PATH`, asks what to install for each, shows every file that it will create or change, and writes after you confirm. In a script, `ari install --yes` takes the recommended choices.

Create a task:

```sh
ari task --new "Greet by name" --scope "hello.sh"
```

Then write its contract, `.ari/tasks/greet-by-name.md`. Each criterion names the checks that prove it, and a check is a shell command:

```markdown
---
title: "Greet by name"
pack: "basic"
scope: ["hello.sh"]
criteria:
  - id: "AC-1"
    text: "hello.sh greets the person whose name it gets"
    checks: ["greets"]
checks:
  greets:
    run: 'test "$(sh hello.sh Ada)" = "Hello, Ada"'
---
Write hello.sh, a script that prints a greeting.
```

Start the task, do the work, and let ari decide whether it is done:

```sh
ari task greet-by-name --start
echo 'echo "Hello, $1"' > hello.sh
ari check
ari done
git add --all
git commit -m "Greet by name"
```

The second command is the work, which you would normally leave to an agent. An agent that you start in the repository learns the loop from ari's hooks or from the block that `ari install` wrote into `AGENTS.md`: ask `ari next`, stay inside the scope, run `ari check`, finish with `ari done`.

## Commands

| Task | Command |
| --- | --- |
| Print the one next action | `ari next` |
| List the tasks, or show one | `ari task`, `ari task <id>` |
| Create a task, start it, or ask a person | `ari task --new <title>`, `ari task <id> --start`, `ari task <id> --block <question>` |
| Evaluate the current stage without recording anything | `ari check` |
| Record the evidence and advance, or see every failing gate | `ari done` |
| Decide what waits for you: approvals, answers, changed contracts, trust | `ari approve` |
| Let an agent file the text of a decision | `ari propose <id> --answer <text>` |
| Remember something for the task, or for the project | `ari note <text>`, `ari note --global <text>` |
| Print what an agent should know about the task | `ari context` |
| Search, browse and consolidate the project's knowledge | `ari memory` |
| Remove merged tasks and old knowledge from `.ari/` | `ari compact` |
| Set ari up, check the setup, or take it out again | `ari install`, `ari doctor`, `ari uninstall` |
| Look for a newer version, and install it | `ari update`, `ari update --apply` |
| Check the tasks against git history, as CI does | `ari verify --base <ref>` |
| Drive one task, or every ready task, with agents | `ari run --task <id>`, `ari run --all` |
| Ask a review agent about a change | `ari review` |
| Configure the agents that ari starts | `ari agents` |
| Choose commands from a menu | `ari -i` |

`ari` on its own prints the help and suggests up to three next commands. `ari <command> --help` lists the options. Commands that report data take `--json` and then write one document to stdout; the exit code is `0` for success, `1` for a failure, failing gates included, and `2` for a usage error. The [command reference](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/reference.md) has the details.

## Shell completions

`ari completions bash`, `ari completions zsh` and `ari completions fish` print static completion scripts for both `ari` and `ariadne` that call no program. Add `eval "$(ari completions bash)"` to `~/.bashrc`, which also works in the bash 3.2 of macOS and needs no bash-completion, or `source <(ari completions zsh)` to `~/.zshrc` below the line that runs `compinit`, or install the fish script with `ari completions fish > ~/.config/fish/completions/ari.fish`, and once more as `ariadne.fish` if you use that name.

## How it works

**A task** starts as a contract: a scope, criteria and checks. Starting it freezes the contract, so a later change needs a person's consent. `ari done` records a failed attempt with its evidence, and after three of them, unless the contract sets another budget, the task is blocked for a person. Waiting for an approval or for a reviewer spends no attempt. See [Tasks and decisions](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/tasks.md).

**People decide.** Agents never run `ari approve`: their hooks refuse it, and ari asks you to confirm each decision with a security key, with Touch ID or with a key press in a terminal. A decision can also be [signed with your SSH key](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/tasks.md#signed-decisions), which is the one proof that CI can check.

**Packs** are methods written as data: ordered stages, each with an instruction and gates. `basic` has one stage; `sdlc`, `tdd`, `bugfix`, `spec-driven`, `refactor`, `spike` and `feature` add designs, approvals, reviews and tests that must fail first. Choose the default with `ari install --pack tdd` or one per task with `ari task --new <title> --pack bugfix`, or write your own in `.ari/packs/`. See [Packs](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/tasks.md#packs).

**Memory** has tiers: a journal of the running task, notes that stay with the task, and knowledge in `.ari/knowledge/` that is committed and reviewed like code. `ari context` picks what fits the task within a token budget, and `ari memory --sleep` merges and archives entries so that the knowledge stays small. Task notes and knowledge are committed, so keep private facts in `ari note --local`, which never leaves the clone. See [Memory](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/memory.md).

**Integrations** put the same rules at several places. Agent hooks for Claude Code, Codex CLI, Gemini CLI, Antigravity CLI, Cursor and GitHub Copilot CLI give the agent its context and stop edits outside the scope. Git hooks check commits and pushes for everybody. CI runs `ari verify --base <ref>`, which repeats the checks and compares every record with git history; it is the boundary, because hooks can be bypassed. With Claude Code's hooks ari also switches off Claude Code's own auto memory. See [Setting up](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/setup.md).

**Unattended runs** work without you. `ari run --all` gives every ready task its own worktree and branch, drives it with the agents that you configured, checks the result on the combined tree and moves the branch `ari/integration` forward. Your checkout never changes, and ari never pushes: you merge the branch when you want it. See [Running agents](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/runs.md).

**Trust.** `.ari/config.json` and project packs can name commands that ari starts. Like direnv with an `.envrc`, ari starts them only after you have read and trusted them on this machine with `ari approve --config`. The checks of a contract are not part of that: they run with the same trust as package scripts, so review a repository's `.ari/` before you run `ari done` in it. See [Trust](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/reference.md#trust) and the [security policy](https://github.com/r5n-labs/clis/blob/develop/SECURITY.md).

## Tuning ari to a repository

`ari install` writes a configuration that works as it is. Three keys in `.ari/config.json` depend on your repository, and ari cannot derive them: `testGlobs` names the test files that some stages protect, `regression.setup` prepares a checkout of the base commit for the `bugfix` pack, and `checkTimeoutSeconds` must lie above your slowest check. The reference explains [how to choose and rehearse them](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/reference.md#tuning-ari-to-a-repository).

## Documentation

| Guide | Covers |
| --- | --- |
| [Setting up](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/setup.md) | One repository or your whole machine, agent hooks, git hooks, CI, Claude Code's auto memory, updates |
| [Tasks and decisions](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/tasks.md) | Contracts, stages, packs, designing a feature, approvals, answers and signatures |
| [Memory](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/memory.md) | Notes, knowledge, private facts, browsing, consolidating, snapshots, importing from Claude Code |
| [Running agents](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/runs.md) | Agents, routing and reviews, one task or the whole queue without you, notifications and costs |
| [Command reference](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/reference.md) | Every command, option, setting, JSON document, error and hook |
| [Design](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/design.md) | How contracts, gates, memory, verification and trust work, and why |
| [Agents at user scope](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/agents-user-scope.md) | What each agent reads from your home directory |
| [Upgrading](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/upgrading.md) | What to do when you come from an older version |
| [Changes from the TypeScript Ariadne](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/changes-from-ts.md) | What differs from 0.18 and earlier, and why |

## Upgrading

Versions up to 0.18 were written in TypeScript and needed Bun. Everything in `.ari/` and the installed hooks carry over; [Upgrading](https://github.com/r5n-labs/clis/blob/develop/docs/ariadne/upgrading.md) has the steps, also from 0.7, whose commands had other names.

## Development

### Build and test

Ariadne is written in [Blood](https://github.com/anomalyco/blood). You need the toolchain that the repository's `workspace.blood` pins and, on Linux, Clang 16 or later (18 or later on arm64). From the root of the repository:

```sh
sh scripts/install-blood.sh         # installs the toolchain in ~/.blood
~/.blood/bin/blood pkg fetch        # once per checkout
sh scripts/test.sh ariadne          # builds pkg/ariadne/.build/ari and runs every test
sh scripts/test.sh ariadne -k cli:  # one area
```

[AGENTS.md](https://github.com/r5n-labs/clis/blob/develop/pkg/ariadne/AGENTS.md) describes the layout, the rules and the packaging.

## Licence

[Apache 2.0](https://github.com/r5n-labs/clis/blob/develop/LICENSE).
