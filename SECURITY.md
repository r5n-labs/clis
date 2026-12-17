# Security policy

This policy covers every package in [r5n-labs/clis](https://github.com/r5n-labs/clis).

## Supported packages

| Package | Supported |
| --- | --- |
| [`@r5n/sisyphus`](packages/sisyphus) | the latest release |
| [`@r5n/hydra`](packages/hydra) | the latest release |
| [`@r5n/atlas`](packages/atlas) | the latest release |
| [`@r5n/argus`](packages/argus) | the latest release |
| [`@r5n/ariadne`](packages/ariadne) | the latest release |

Fixes ship as a new release of the affected package; older releases do not get backports. `@r5n/cli-core` and `@r5n/tools` are private and bundled into every CLI at build time, so a flaw in them is fixed by releasing each package that contains it.

## Reporting a vulnerability

Please do not open a public issue or pull request for a vulnerability.

Use GitHub's private vulnerability reporting for this repository: <https://github.com/r5n-labs/clis/security/advisories/new>. Say which package and version you ran, what you did, what you expected and what happened instead, and what an attacker gains. A proof of concept helps; do not include real credentials.

The report stays private between you and the maintainers, and the discussion and the fix happen in that thread. Once a fix is released, the maintainers can publish the advisory.

## Trust model

Each tool runs commands on your machine, so it matters whose commands they are. In this list, "repository trust" means the trust you already give to a repository's own code when you run its tests or its package scripts.

- **Ariadne** runs, with repository trust, the `checks` and `invariants` of a task contract (`.ari/tasks/*.md`). It runs the commands that `.ari/config.json` and the project packs in `.ari/packs/` define (the `agents` entries, `review.command`, `review.argus`, `regression.setup`, `run.setup`, `run.notify` and `command` gates) only once you have trusted them on this machine, as described below.
- **Atlas** applies the nearest project `.atlas/config.json` automatically and can read secret files outside the project. It refuses a project config that another user owns or that everyone can write, and `ATLAS_TRUSTED_DIRS` trusts a project root explicitly; see its [trust model](packages/atlas/docs/reference.md#trust-model).
- **Hydra** registers self-hosted runners that execute the jobs of the repositories they serve. Register runners only for repositories that you trust; see [its README](packages/hydra/README.md).
- **Sisyphus** runs `git`, and `npm`, `gh` or `glab` when you enable tags, pushes, publication or provider releases. By default `roll` only updates local files and makes the commit.
- **Argus** reads the source files that you configure and sends selected context to a model endpoint, as described under [what leaves the machine](#what-leaves-the-machine).

### The Ariadne trust record

A repository can carry an `.ari/config.json` that starts processes: agent commands, a review command, the argus command of `review.argus`, regression setup commands, the worktree setup commands of `run.setup`, the notify command of `run.notify` and `command` gates in project packs. Cloning such a repository must not be enough to run them. Ariadne therefore starts them only when one of these holds:

1. `ARI_TRUST_CONFIG=1` is set in the environment. This is the explicit opt-in for CI, where you control which repository is checked out. Nothing is recorded.
2. A record in `~/.ari/trust/` pins the repository's real path and the SHA-256 of the canonicalised executable part of its configuration (every agent entry, `review.command`, `review.argus`, `regression.setup`, `run.setup`, `run.notify` and the project packs' command gates). Change any of them and the record no longer matches.
3. You answer yes at the prompt of a terminal, whose default is no.

Otherwise Ariadne refuses with exit code 1 and a hint that names `ari approve --config`. `ari approve --config` shows the exact commands, and with `--yes` or `--revoke` records or revokes the trust; agents' hooks refuse it, because the decision is a person's. Reading commands, `ari verify`, the git and agent hooks and gates that only run a contract's checks work without it. [The command reference](packages/ariadne/docs/reference.md#trust) lists what the record gates and what it never blocks.

The record does not cover:

- the `checks` and `invariants` of task contracts, which keep repository trust like package scripts, and anything those scripts run;
- a repository that you trusted and that then changed in a way that the record does not pin, such as its routing (including the model names that it passes to `modelFlag` or `{model}`), its tests or its source;
- what an agent that you started does, once it runs. Agents get a minimal environment by default, so a token in your shell reaches one only when its `env` names it or `inheritEnv` is `true`, but an agent runs with your user's rights and can edit the repository. Ariadne never adds permission-bypass flags, and a review agent runs in a temporary copy whose verdict counts only when neither the copy nor the working tree changed. In that copy, the project settings, hooks, MCP servers and skills that Claude Code, Codex CLI, Gemini CLI and OpenCode load are renamed, `.env` and `.env.*` files are left out, and the instruction files, `@` imports and package manager or runtime settings files (`.npmrc`, `bunfig.toml`, `.tool-versions` and similar) that the change touches are as at the task's base, and the git commands that ari runs run no hooks in the copy or while they hash your working tree, no filters in the copy, and look programs up only through the absolute entries of `PATH`, while your user-level settings, servers and hooks apply as usual; [the command reference](packages/ariadne/docs/reference.md#what-the-review-copy-holds) says what that covers and what it does not. Every preset's review command is read-only on its own, and the `opencode` preset has none: it offers the task role only, because OpenCode's `plan` agent (checked with OpenCode 2.5.1) refuses its edit tools outside `~/.opencode/plan/`, which stays writable outside the copy, but by default it can run shell commands and start a subagent that edits, and a user-level `permission` that allows `edit` lets it edit too. Permission asks are refused in its headless runs, so a project that wants OpenCode to edit without asking configures that in its own `opencode.json`. `--model` lands after the message, and its private server, a terminal helper and shell commands run in process groups of their own, outside ari's, though none outlived a run in those checks. If you configure OpenCode as a reviewer by hand, remember that the copy check catches a write in the copy, not one elsewhere; deny `edit`, `shell` and `subagent` for `plan` in your user-level OpenCode configuration, and do not pass `OPENCODE_CONFIG` or `OPENCODE_CONFIG_DIR` to a reviewer through `inheritEnv`, since they can load the configuration that the copy withholds. [The `opencode` preset](packages/ariadne/docs/reference.md#the-opencode-preset) records what was observed.

Agent hooks and the shell hook are early feedback, not a security boundary; `ari done`, `ari verify`, the git hooks and CI decide. [The design notes](packages/ariadne/docs/design.md#security) list what the shell hook does not analyse.

An agent can rewrite the task records and contracts under `.ari/tasks/` as easily as any other file, so `ari verify --base <ref>` in CI takes its authority from git history: the contract and frozen hashes of the commit that started each task, the pack and configuration that its frozen gates hash names, the commit that finished it, the locked files' blobs in git and the deleted records in the log. A record or contract rewritten after that fails, and a command that only a rewritten record or contract names never runs. Run it on a checkout with the full history. Verify recomputes the design (artifact), criteria, regression and command gates of every passed stage, decides from the configuration that the task ran under whether a review was a person's (from the fork's configuration when no commit holds the frozen gates), fails a gate that a person passed without an approval and its `approved` event in the record, and fails a record that leaves out a gate it recomputes. A record's base counts only when git proves it, in the clone and an ancestor of the commit that started the task, and, when the branch under review wrote it, a descendant of the fork; otherwise the locked files and the regression checks are compared with the parent of that commit (or the fork). A design that fails the criteria frozen now is traced against the contract that git holds for the moment its stage passed, and only when a contract change that `ari approve --contract` recorded follows that stage. What `ari verify` takes on trust, each task entry of its report lists as `attested`:

- approvals by people, answers and accepted contract changes, which carry no signature; verify checks that an approval and its event exist, not that a person made them;
- the verdicts of review agents and review commands, a pack's command gate that runs `ari review` included, and a reviewer that a commit inside the range configured, because the frozen gates hash picks the configuration the task ran under;
- tests-unchanged, whose test files at the start of a stage are not in git;
- the outcome of checks that only an earlier stage ran and that it expected to fail;
- a design that git ignores through rules older than the range, and a design traced against the contract in force when its stage passed, because the record says that a person accepted a contract change after it;
- command gates and `regression.setup` that the configuration does not trust on the machine that verifies, and regression gates whose recorded base does not count;
- the locked files of a task whose recorded base does not count, such as a `--single-branch` clone after a rebase, compared with the parent of the start commit or the fork, or with the record's lock hashes when the history holds no start commit;
- a base that the branch wrote and that is older than the parent of the start commit, which counts because it descends from the fork;
- the scope of a squash commit that starts and finishes several tasks, which is the union of their scopes, so a task added in the same commit widens it; that task is verified from its own contract in that commit.

A CI that sets `ARI_TRUST_CONFIG=1` re-runs every command gate of a project pack and `regression.setup`, which may start processes that need credentials; set it only for a repository that you control.

Task scopes exempt only ari's own state and configuration under `.ari/`, so any other file there, such as `.ari/sneaky.test.ts`, is checked like any file. The configuration itself (`.ari/config.json`, the project packs in `.ari/packs/` and `.ari/allowed_signers`) decides which gates a task meets, and a branch can change it together with its own tasks; `ari verify` lists such changes in `configChanges` but does not fail them. Protect these paths with a CODEOWNERS entry, for example `/.ari/config.json`, `/.ari/packs/` and `/.ari/allowed_signers` owned by the people who decide the gates, and with branch protection that requires their review. When `requireTask` is true in the configuration at `<ref>`, `ari verify --base <ref>` also fails every changed path that no task's scope and window covers, such as a change committed with `git commit --no-verify` after a task finished.

Verify reads every record, contract, pack and locked file that it judges, and resolves `HEAD` to a commit, before it runs the first command, so a check of one task cannot write a deleted record back or move `HEAD` to change another task's verdict. The commands share one checkout and run one after another, in the order the tasks started. After each command verify compares `HEAD`, the index, the git configuration, the ignore rules, the tracked files and the untracked files that git does not ignore with their state before the first command; when a command changed them, its check fails and verify runs no further command, so every check that has not run fails too. A command can still change what a later command sees through what verify does not compare: files that git ignores, such as installed dependencies, files outside the checkout, refs other than `HEAD`, programs on `PATH`, and processes that it leaves running. Running the tasks that started earlier first keeps a command that only a newer task names from reaching an older task's checks that way, but not the older tasks' commands from reaching each other.

[What verify trusts](packages/ariadne/docs/reference.md#what-verify-trusts) has the rules.

Ariadne no longer starts an MCP server or writes skills. To name the leftovers of ari 0.7, `ari doctor`, `ari install` and bare `ari` read the files that 0.7 wrote, and `ari doctor` and `ari install` also read Claude Code's state file (`~/.claude.json`, and `.claude.json` in `$CLAUDE_CONFIG_DIR`) for a server that was added there by hand. ari never writes that file; `ari uninstall --mcp --skills` removes only what 0.7 wrote itself.

## What leaves the machine

Ariadne opens no network connection of its own. The agent CLIs that it starts do, to their own providers and under their own terms.

- With `run.notify` set, `ari run --all` gives its command one JSON event per task that needs a person, per integrated task and at the end of the run. An event carries the run id, the integration branch, absolute paths (the launch checkout, the task's worktree), which name your home directory, the task id, stage and person action, and `reason`: untrusted text that holds an agent's question or git's error output and can carry markup or mentions. A command that posts to a chat service or another endpoint sends all of that there, so escape what it posts. The command runs only for a trusted configuration, with a minimal environment plus the variables that `run.notify.env` names, and its output is written only to `<git-common-dir>/ari/run/logs/<run>/notify.log` (mode 0600).
- `ari review` sends the task contract, the list of changed files and the diff since the task's base, cut to about 120 KB, to the review agent command in `.ari/config.json`. The diff can contain any file in the task's scope, so review it as you would a pull request that you send to that provider.
- With `review.argus` set, `ari review` and the review gate start argus. In `mode: "cached"` (the default) argus reads answers that it already holds, so nothing leaves the machine through it, and it gets no credentials. In `mode: "run"` argus sends the source context of the changed files that it has no answer for to the endpoint of its model, with the model credentials from your environment, and `ari review` says so before it starts. Either way the candidates that argus flags are added to the prompt of the review agent, so they go wherever that prompt goes. Argus runs with a minimal environment and only for a trusted configuration, and a review whose working tree changes while argus runs is stopped. With `review.argus.verdicts`, ari also starts `argus report create` and, for the answers that the review agent gave about named candidates, `argus report verify`: neither makes a model request or gets a credential, so nothing new leaves the machine, and the answers and their rationales are written only to argus's own state beside its config.
- `ari run` sends the task agent the task's context pack (the contract, its notes and the relevant project knowledge), the stage instruction and, after a failure, the failing gates with the tails of their output.
- The context pack and the session brief carry this clone's local knowledge (`ari note --local`), which can hold private facts, so they reach the provider of the agent that reads them, `ari run`'s task agent included.
- `ari run --all` copies ignored files of the launch checkout into each task worktree under `<main checkout>/.ari-worktrees/<id>/`: every file that a `run.copy` glob matches (a `.env` file only when an entry names it without a wildcard) and the agent settings files that hold ari's hooks. The copies stay there until ari removes the worktree after integrating the task, so a worktree that waits for a person keeps them; the agent that works there can read them and send them to its provider like any file of the checkout.
- `ari run` keeps a log of everything that each agent process prints, under `<git-common-dir>/ari/run/logs/`, and the run report's `tail` repeats the last lines of the log of an `unavailable` task. Both hold whatever the agents printed, secrets included. The logs and the reports are created with mode 0600 in directories of mode 0700, never leave the clone, and are pruned with the newest 20 runs; nothing sends them anywhere. With parallel workers, the worker logs under `<git-common-dir>/ari/run/workers/` hold each child's stderr, which carries what its agents printed, stay in the clone with mode 0600 and are pruned with the reports.
- Argus sends the code context that it selects for each question to the endpoint of the configured model: TypeSafe for Jev (or the URL in `TYPESAFE_API_URL`), or Cloudflare Workers AI for Clef, unless `CLEF_API_URL` (for `clef`) or `CLEF_FLASH_API_URL` (for `clef-flash`) names a self-hosted endpoint, which then receives the source with that model's own key (`CLEF_API_KEY` or `CLEF_FLASH_API_KEY`). The URLs and API credentials come from the process environment only, travel only to that endpoint, and are never written to Argus's configuration, cache or reports. `argus run --dry-run`, configuration commands and report commands make no model request. [The models guide](packages/argus/docs/models.md) has the details.
- Hydra talks to the GitHub API with your `gh` login or GitHub App to register runners, and downloads the runner software. Sisyphus uses GitHub, GitLab and the npm registry for the pull request, release and publishing operations that you enable.

## Hardening

- Read `.ari/` and any `.atlas/config.json` of a repository that you do not know before you run its commands, and run `ari approve --config` rather than `ari approve --config --yes` the first time, so that you see the commands.
- Set `ARI_TRUST_CONFIG=1` only in environments where the checked-out configuration is yours, never in a shell profile.
- Give an agent the variables it needs through `env`, and keep `inheritEnv` off.
- Provide model and registry credentials through the environment, never through a configuration file that you commit.
