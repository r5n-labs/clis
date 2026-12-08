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

- **Ariadne** runs, with repository trust, the `checks` and `invariants` of a task contract (`.ari/tasks/*.md`). It runs the commands that `.ari/config.json` and the project packs in `.ari/packs/` define (the `agents` entries, `review.command`, `review.argus`, `regression.setup` and `command` gates) only once you have trusted them on this machine, as described below.
- **Atlas** applies the nearest project `.atlas/config.json` automatically and can read secret files outside the project. It refuses a project config that another user owns or that everyone can write, and `ATLAS_TRUSTED_DIRS` trusts a project root explicitly; see its [trust model](packages/atlas/docs/reference.md#trust-model).
- **Hydra** registers self-hosted runners that execute the jobs of the repositories they serve. Register runners only for repositories that you trust; see [its README](packages/hydra/README.md) for the isolation each driver gives.
- **Sisyphus** runs `git`, and `npm`, `gh` or `glab` when you enable tags, pushes, publication or provider releases. By default `roll` only updates local files and makes the commit.
- **Argus** reads the source files that you configure and sends selected context to a model endpoint, as described under [what leaves the machine](#what-leaves-the-machine).

### The Ariadne trust record

A repository can carry an `.ari/config.json` that starts processes: agent commands, a review command, the argus command of `review.argus`, regression setup commands and `command` gates in project packs. Cloning such a repository must not be enough to run them. Ariadne therefore starts them only when one of these holds:

1. `ARI_TRUST_CONFIG=1` is set in the environment. This is the explicit opt-in for CI, where you control which repository is checked out. Nothing is recorded.
2. A record in `~/.ari/trust/` pins the repository's real path and the SHA-256 of the canonicalised executable part of its configuration (every agent entry, `review.command`, `review.argus`, `regression.setup` and the project packs' command gates). Change any of them and the record no longer matches.
3. You answer yes at the prompt of a terminal, whose default is no.

Otherwise Ariadne refuses with exit code 1 and a hint that names `ari trust`. `ari trust` shows the exact commands and records or revokes the trust. Reading commands, `ari verify`, the git and agent hooks, the MCP read tools and gates that only run a contract's checks work without it. [The command reference](packages/ariadne/docs/reference.md#trust) lists what the record gates and what it never blocks.

The record does not cover:

- the `checks` and `invariants` of task contracts, which keep repository trust like package scripts, and anything those scripts run;
- a repository that you trusted and that then changed in a way that the record does not pin, such as its routing (including the model names that it passes to `modelFlag` or `{model}`), its tests or its source;
- what an agent that you started does, once it runs. Agents get a minimal environment by default, so a token in your shell reaches one only when its `env` names it or `inheritEnv` is `true`, but an agent runs with your user's rights and can edit the repository. Ariadne never adds permission-bypass flags, and a review agent runs in a temporary copy whose verdict counts only when neither the copy nor the working tree changed. In that copy, the project settings, hooks, MCP servers and skills that Claude Code, Codex CLI and Gemini CLI load are renamed, `.env` and `.env.*` files are left out, and the instruction files, `@` imports and package manager or runtime settings files (`.npmrc`, `bunfig.toml`, `.tool-versions` and similar) that the change touches are as at the task's base, and the git commands that ari runs run no hooks in the copy or while they hash your working tree, no filters in the copy, and look programs up only through the absolute entries of `PATH`, while your user-level settings, servers and hooks apply as usual; [the command reference](packages/ariadne/docs/reference.md#what-the-review-copy-holds) says what that covers and what it does not.
- what the `ariadne-setup` skill has an agent do once a person types `/ariadne-setup` in Claude Code. The skill is text and writes nothing itself, but its steps have the agent run the repository's own install and test commands in a throwaway clone, with your rights and your environment, and propose changes to `.ari/config.json` that take effect only when you run `ari trust`. ari writes this skill for Claude Code alone, with `disable-model-invocation: true`, a key that Claude Code honours and that ari has not verified for other agents.
- what `ari setup` starts. It runs your own Claude Code in manual permission mode with settings that ari passes on the command line, and it refuses to start without a terminal. The settings override `ARI_TRUST_CONFIG` with an empty value (a project's `.claude/settings.json` can set `env`, so removing the variable would not be enough), deny reads of `.env`, `.env.*`, `.pem` and `.key` files and edits of `.ari/`, `.claude/settings*.json` and `.mcp.json`, deny the people-only commands (as `ari` and `ariadne`, also with `--json` or `-j` before the command name), and ask before edits of `.agents/skills`; the session also gets no `.mcp.json` servers. These rules are best effort: a deny rule outranks your allow rules, but Claude Code matches the command text as written, so a spelling that the rules do not name (an absolute path to the program, `bunx`, `sh -c`) is not denied by them; the shell hook of a repository that has ari's hooks is a second guard, and Claude Code still prompts for a Bash command that none of your allow rules covers. The launcher cannot stop what Claude Code does once you trust the folder: the project's hooks, `env` in its settings and `apiKeyHelper` run, which is why `ari setup` is for repositories that you already trust. ari finds `ari` and `claude` only through absolute entries of `PATH`, gives the session only those entries, and refuses a `claude` whose real path is inside the repository, so that a repository cannot put a program ahead of the real one. The session runs the repository's own install and test code with your whole environment, including any token in it, and sends repository text and command output to the model provider. When it ends, ari lists what changed, including the git hooks, `.git/config`, the settings, skills, commands and instruction files that later agent sessions load, and the permission rules that the session added to the settings, which outlive it. It says which paths it did not compare, and then it never says that nothing changed.

Agent hooks and the shell hook are early feedback, not a security boundary; `ari done`, `ari verify`, the git hooks and CI decide. [The design notes](packages/ariadne/docs/design.md#security) list what the shell hook does not analyse.

## What leaves the machine

Ariadne opens no network connection of its own. The agent CLIs that it starts do, to their own providers and under their own terms.

- `ari review` sends the task contract, the list of changed files and the diff since the task's base, cut to about 120 KB, to the review agent command in `.ari/config.json`. The diff can contain any file in the task's scope, so review it as you would a pull request that you send to that provider.
- With `review.argus` set, `ari review` and the review gate start argus. In `mode: "cached"` (the default) argus reads answers that it already holds, so nothing leaves the machine through it, and it gets no credentials. In `mode: "run"` argus sends the source context of the changed files that it has no answer for to the endpoint of its model, with the model credentials from your environment, and `ari review` says so before it starts. Either way the candidates that argus flags are added to the prompt of the review agent, so they go wherever that prompt goes. Argus runs with a minimal environment and only for a trusted configuration, and a review whose working tree changes while argus runs is stopped. With `review.argus.verdicts`, ari also starts `argus report create` and, for the answers that the review agent gave about named candidates, `argus verify --import`: neither makes a model request or gets a credential, so nothing new leaves the machine, and the answers and their rationales are written only to argus's own state beside its config.
- `ari run` sends the task agent the task's context pack (the contract, its notes and the relevant project knowledge), the stage instruction and, after a failure, the failing gates with the tails of their output.
- Argus sends the code context that it selects for each question to the endpoint of the configured model: TypeSafe for Jev (or the URL in `TYPESAFE_API_URL`), or Cloudflare Workers AI for Clef, unless `CLEF_API_URL` (for `clef`) or `CLEF_FLASH_API_URL` (for `clef-flash`) names a self-hosted endpoint, which then receives the source with that model's own key (`CLEF_API_KEY` or `CLEF_FLASH_API_KEY`). The URLs and API credentials come from the process environment only, travel only to that endpoint, and are never written to Argus's configuration, cache or reports. `argus check`, configuration commands and report commands make no model request. [The models guide](packages/argus/docs/models.md) has the details.
- Hydra talks to the GitHub API with your `gh` login or GitHub App to register runners, and downloads the runner software. Sisyphus uses GitHub, GitLab and the npm registry for the pull request, release and publishing operations that you enable.

## Hardening

- Read `.ari/` and any `.atlas/config.json` of a repository that you do not know before you run its commands, and run `ari trust` rather than `ari trust --yes` the first time, so that you see the commands.
- Set `ARI_TRUST_CONFIG=1` only in environments where the checked-out configuration is yours, never in a shell profile.
- Give an agent the variables it needs through `env`, and keep `inheritEnv` off.
- Provide model and registry credentials through the environment, never through a configuration file that you commit.
