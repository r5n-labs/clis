# Setting up

[Ariadne](../../pkg/ariadne/README.md) / Setting up

This guide sets ari up in a repository, in CI and for your own account, and says what each part does. The [command reference](reference.md#setup) has every option, warning and JSON field.

## One repository

Run `ari install` in a repository that has at least one commit. In a terminal it is guided: it shows what is already there, finds the agents on your `PATH`, asks what to install for each, prints every file that it will create or change, and writes after you confirm. Then it checks the result and prints the command that undoes each part. Run it again at any time: when everything is current it says so and asks nothing.

| Part | What is written | Set up with |
| --- | --- | --- |
| Configuration | `.ari/config.json` | `ari install`, `--pack <name>` for the default pack |
| Instructions | a managed block in `AGENTS.md` that teaches any agent the loop | `ari install` |
| Agent hooks | the settings file of the agent, such as `.claude/settings.json` | `ari install --agent <name> --hooks` |
| Git hooks | `pre-commit` and `pre-push` | `ari install --git-hooks` |
| Agents that ari starts | `agents` and `routing` in `.ari/config.json` | the guided install, or `ari agents add <preset>` ([Running agents](runs.md)) |
| Signed decisions | `.ari/allowed_signers` and `decisions.signing` | `ari install --signing`, by a person ([Signed decisions](tasks.md#signed-decisions)) |

Without a terminal ari asks nothing, so pass your choices as flags. `--yes` takes the recommended ones, and `--dry-run` prints the plan and writes nothing:

```sh
ari install --agent claude,codex --yes --dry-run
ari install --agent claude,codex --yes
```

A bare `ari install` in a script writes only the configuration and the `AGENTS.md` block and leaves all hooks alone.

Commit what was written, `.ari/`, `AGENTS.md` and the hooks files of the agents, so that everybody who works on the repository gets it. Git hooks are not part of a commit: every clone needs `ari install --git-hooks` once. Where lefthook, husky or `core.hooksPath` manages the git hooks, ari does not touch them and prints the lines to add.

`ari doctor` checks the whole setup later without changing anything and names the fix for each problem. In a pipeline, `ari install --agent claude,codex --yes --check` exits 1 when a file is missing or out of date. Then [tune the few settings](reference.md#tuning-ari-to-a-repository) that depend on your repository.

## The layers

Each layer catches what the one before it cannot. Only the last one is a boundary, because everything on your machine can be bypassed by a program that runs as you.

| Layer | Works with | What it does |
| --- | --- | --- |
| `AGENTS.md` block | every agent that reads `AGENTS.md` | tells the agent the loop, where memory goes and what only people decide |
| `ari --help --json` | every agent with a shell | describes every command and option as one document |
| Agent hooks | Claude Code, Codex CLI, Gemini CLI and Antigravity CLI; Cursor and GitHub Copilot CLI in part | give the agent its context, refuse edits outside the scope, keep it working until `ari done` has passed |
| Git hooks | every agent and person | `pre-commit` checks the scope of the staged files, `pre-push` checks records, contracts, scope, locks and signatures without running a command |
| CI | everything that is merged | `ari verify --base <ref>` repeats the checks and compares every record with git history |

### Agent hooks

- **At the start of a session** the agent gets the context of the active task, or a short brief of the tasks that can start, with the next action, a few fixed rules and where memory goes.
- **Before an edit or a shell command** ari refuses writes outside the scope, to locked files and to its own records, and it refuses the commands that only people run. A refusal says what to do instead. The hooks never ask a person, so a tool call never waits for a permission prompt.
- **When the agent wants to stop** while the stage has no passing evidence, it is told to run `ari done`.
- **Before the agent compacts its context** ari saves a [snapshot](memory.md#snapshots). Antigravity CLI has no event for this.

The shell hook reads a command as text and does not run or resolve shell code. It catches common mistakes, not intent; [the design](design.md#what-the-shell-hook-is-for) says what it can and cannot see. [Agent hooks](reference.md#agent-hooks-ari-install---agent-name---hooks) in the reference lists the files and events per agent.

### CI

Make `ari verify --base <ref>` a required check on pull requests. It needs the full history and whatever the checks of your tasks need:

```yaml
name: Ariadne
on: pull_request
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
          ref: ${{ github.event.pull_request.head.sha }}
      # Install here what the checks of your tasks need.
      - run: npm install -g @r5n/ariadne
      - run: ari verify --base "$BASE_SHA"
        env:
          BASE_SHA: ${{ github.event.pull_request.base.sha }}
```

- It re-runs the checks and invariants of the tasks in the range, recomputes designs, criteria and regression gates, and fails when a record or a contract differs from what git history says was frozen. It names each command on stderr as it starts and prints the end of the output of each one that fails, with private data redacted.
- It lists as `attested` what git cannot prove, such as an approval that nobody signed.
- A check must leave the checkout as it found it, apart from files that git ignores. ari runs no further command after one that did not.
- The commands that `.ari/config.json` and project packs define run only with `ARI_TRUST_CONFIG=1` in the environment. Set it for a repository whose configuration you control; without it those gates are attested.
- With `"requireTask": true` in `.ari/config.json`, every changed path must lie in the scope of a task, so a commit made with `--no-verify` is found. That needs git 2.36 or later when the range holds a merge.
- Changes to `.ari/config.json`, `.ari/packs/` and `.ari/allowed_signers` are listed and never fail, although they decide what a task has to pass. Protect these files with a CODEOWNERS entry and branch protection.

[What verify trusts](reference.md#what-verify-trusts) has the full rules.

The `pre-push` hook runs plain `ari verify`, which starts no command, so a push does not wait for your tests and a branch whose checks fail still passes it. To run them at push time as well, put `ari verify --base origin/main` in the hook, with a branch that every clone has. `@{upstream}` does not work there: it names no commit on the first push of a branch.

## Your own account

`ari install --scope user` sets ari up once for you instead of per repository, and needs no repository. Run it in a terminal:

```sh
ari install --scope user --dry-run
ari install --scope user
```

It registers ari's session start in the user settings of each agent, so a session in any repository that holds `.ari/` begins with the context and the next action. It also installs the skill `ari`, which teaches the loop, for Claude Code, Codex, Gemini CLI, Copilot CLI and Antigravity CLI. This copy enforces nothing: edits, commands and the end of a turn are only checked where the repository has its own hooks, and there the user copy steps aside. In a repository whose configured commands you have not [trusted](reference.md#trust), it prints fixed rules and nothing from the repository.

Codex runs a new or changed hook only after you review it in `/hooks`. `ari doctor` says when each agent last ran the user hooks. `ari uninstall --scope user` takes everything out again. Both commands apply only in a terminal, and the hooks of a repository refuse them to agents.

[Your home directory](reference.md#your-home-directory---scope-user) has the files and rules, and [Agents at user scope](agents-user-scope.md) says what each agent reads from your home.

## Claude Code

**Auto memory.** Claude Code keeps notes of its own in `MEMORY.md` below `~/.claude/projects/`. Where ari is installed it is the agent's one memory, so ari's Claude Code hooks come with `"autoMemoryEnabled": false` in `.claude/settings.json`. A value that you set yourself stays. A committed `.claude/settings.json` switches auto memory off for everybody who opens the repository in Claude Code, also for people who do not use ari. To keep what Claude Code has already remembered, [import it](memory.md#importing-claude-codes-memory). [The reference](reference.md#claude-code-auto-memory) names the settings that can switch it back on.

**`CLAUDE.md` hides `AGENTS.md`.** Claude Code reads `AGENTS.md` only when no `CLAUDE.md`, `.claude/CLAUDE.md` or `CLAUDE.local.md` in the working directory or above it hides it. Add the line `@AGENTS.md` to such a file. `ari install` and `ari doctor` name each file in the root of the repository and above it that needs the line. A `CLAUDE.md` in a subdirectory hides `AGENTS.md` only for a session that starts there, and ari does not warn about it; the session start hook still gives that session the rules.

## Staying up to date

ari tells you about a newer release and never updates itself. At most once a day, the start of a session in a repository with `.ari/` asks the npm registry in the background which version is the latest; it sends no credentials, and the session does not wait. The notice then appears at the start of a session, in bare `ari` and in `ari doctor`.

```sh
ari update             # look now
ari update --dry-run   # show the command that would run
ari update --apply     # update with the package manager that installed ari, in a terminal
```

`ari update --notify off` turns the check and the notices off for you, and `ARI_UPDATE_CHECK=0` turns them off for one environment. [The update check](reference.md#the-update-check) lists the other switches and how to use a mirror of the registry.

**Update everybody before you commit hooks for Antigravity CLI.** An ari from before that support does not know the agent, so with `.agents/hooks.json` in the repository every edit and every command of Antigravity CLI is refused until that person updates. It also refuses a configuration that names one of the two Antigravity usage parsers in `run.usage`, which concerns CI as well.

## Taking ari out

`ari uninstall` removes the agent hooks, the auto memory setting and the git hooks and gives every file back byte for byte, as long as nothing changed it since. `--dry-run` shows the plan. It leaves `.ari/`, your tasks and the `AGENTS.md` block alone and says how to remove them. Agents' hooks refuse the command, so an agent cannot take its own guardrails away. See [`ari uninstall`](reference.md#ari-uninstall---agent-list---hooks---git-hooks---mcp---skills---scope-projectuser---dry-run---yes-json).
