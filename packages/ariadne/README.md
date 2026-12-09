<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/packages/ariadne/assets/logo.svg" width="128" alt="Ariadne logo: a thread winding through a labyrinth to its centre">
</p>

# Ariadne

**Give coding agents a thread through every task.**

Ariadne (`ari`) gives each task a contract that says what "done" means, gates that the CLI evaluates itself, and a memory that stays small as the project grows. An agent never closes a task by describing it: `ari done` runs the contract's checks, compares the diff with the declared scope and records the evidence, and CI can verify that evidence later. It works with any agent that can run a shell command, and with people.

Requires [Bun](https://bun.sh) and git.

## Quick start

Install it with Bun, then run the guided setup in a repository that has at least one commit:

```sh
bun add -g @r5n/ariadne
ari install
```

To try an unreleased change, build it from this repository and link the single-file CLI onto your `PATH` instead:

```sh
bun install
bun --filter @r5n/ariadne build
ln -s "$PWD/packages/ariadne/dist/cli.js" ~/.local/bin/ari
```

`ari install` shows what is already set up, finds the agents on your `PATH` and asks what to install for each: `.ari/config.json` and a short managed block in `AGENTS.md` that teaches any agent the loop below, agent hooks, the MCP server, `ariadne` skills that agents load on demand (six for every agent, and a seventh, `ariadne-setup`, that only a person starts and only Claude Code gets), git hooks and, optionally, which agents implement and review tasks. It warns before anything would run twice or clash with lefthook or husky, shows every file it will create or update, writes only after you confirm, then checks the result by starting `ari mcp serve`. Running it again is a status screen: when everything is current it asks nothing.

Without a terminal, or in a script, pass the choices as flags; `--yes` takes the recommended defaults and `--dry-run` prints the plan without writing:

```sh
ari install --init --agent claude,codex --yes
```

After it writes, `ari install` prints what changed with the command that undoes each part, and the commands that lead back to your tasks. `ari doctor` checks the whole setup later without changing anything and names the fix for each problem; `ari install --check` does the same for a pipeline; `ari uninstall` removes hooks, MCP servers, skills and git hooks again and gives every file back byte for byte, leaving `.ari/` and your tasks alone.

`ari install` is built from smaller commands you can also run yourself: `ari init` creates the configuration and the `AGENTS.md` block, and `ari hooks install`, `ari mcp install`, `ari skills install` and `ari agents add` set up one target each.

With Claude Code, `ari setup` then starts a session on `/ariadne-setup` that interviews you about the repository and proposes the test globs, the setup commands of the regression gate, the checks and a few project skills; you edit `.ari/config.json` and run `ari trust` yourself. It needs a terminal, runs Claude Code in manual permission mode with fixed settings, and lists what changed when the session ends. Start it only in a repository that you already trust, and read [what it does](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/docs/reference.md#ari-setup) first.

Create a task and write its contract:

```sh
ari new "Add profile inheritance" --scope "src/profiles/**"
```

Edit `.ari/tasks/add-profile-inheritance.md`: list acceptance criteria, bind each one to a check command, and optionally lock files that must not change. Then:

```sh
ari ready add-profile-inheritance
ari start add-profile-inheritance
```

### Design a feature

To design before you build, create the task with the `feature` pack. Write its contract first, because the design has to list exactly the contract's criteria (`AC-1`, `AC-2` and so on):

```sh
ari new "Add profile inheritance" --pack feature --scope "src/profiles/**"
ari ready add-profile-inheritance
ari start add-profile-inheritance
```

`ari new` also writes the design template to `.ari/designs/add-profile-inheritance.md`. The agent fills its sections, guided by the `ariadne-design` skill, and `ari check` lists every section that is still empty and every criterion that differs from the contract's. `ari snapshot --reason "design ready"` saves the plan, and then a person reads the design and runs `ari approve add-profile-inheritance`. `ari done` moves on to the implement and review stages.

## The loop

| Step | Command | What happens |
| --- | --- | --- |
| Ask what to do | `ari next` | Prints exactly one next action, from the records alone |
| Work | | Change only files inside the task's `scope` |
| Check | `ari check` | Evaluates the current stage's gates without recording an attempt |
| Finish the stage | `ari done` | Records evidence and advances, or prints every failing gate with its output and exits 1 |
| Ask a human | `ari block <id> --reason <question>` | A person answers with `ari resolve <id> --answer <text>` |
| Remember | `ari note "<text>"` | Adds a task note; `--global` adds project knowledge |
| Reload context | `ari context` | Prints the task's context pack within a token budget |

After a failed `ari done` the task keeps its attempt; when the attempt budget (3 by default) is spent, the task is blocked for a human. A changed contract, pack or gate configuration needs `ari amend <id> --reason <text>`. `ari approve <id>` records a human approval for stages that need one; it holds for the working tree the person approved, so a later change needs a new approval, whether a person, an agent or a check makes it.

## Packs

A pack is a methodology written as data: an ordered list of stages, each with an instruction and gates.

| Pack | Stages |
| --- | --- |
| `basic` | implement |
| `sdlc` | design (needs a design document and an approval), implement, review (which runs every check again) |
| `tdd` | red (the checks must fail), green, refactor (tests unchanged) |
| `bugfix` | reproduce, fix (a regression check fails on the base commit and passes now) |
| `spec-driven` | specify (approved), implement |
| `refactor` | refactor (tests unchanged) |
| `spike` | explore (a write-up in `.ari/designs/`) |
| `feature` | design (a structured design whose acceptance criteria match the contract's, and an approval), implement, review |

Choose the default with `ari init --pack tdd`, or per task with `ari new --pack bugfix`. A project can add its own packs in `.ari/packs/<name>.yaml`.

For a pack whose design stage lists required `sections`, such as `feature`, `ari new` also writes `.ari/designs/<id>.md` from a template, and `ari check` names every section that is still empty and every criterion id that the design and the contract do not share. The check is structural: a person's approval is what judges the design.

## Memory

Memory is tiered by how often it changes:

| Tier | Where | Lifetime |
| --- | --- | --- |
| Journal | the worktree's git directory (untracked) | until the task is done and consolidated |
| Task notes | the task record | with the task |
| Knowledge | `.ari/knowledge/*.md` | until archived |

`ari sleep` consolidates memory: it runs after every finished task and before an agent compacts its context. It prunes journals, archives duplicates and stale entries, keeps the knowledge within its byte budget and reports what needs judgement. Every pass is logged, `ari sleep --dry-run` shows what would change, and `ari sleep --undo` gives archived entries back byte for byte.

`ari snapshot` saves a task's plan (contract, stage, design files, notes) and its context pack in the worktree's git directory, so an agent whose context was reset or compacted can read back what it knew. `ari snapshot restore <id>` writes the design files back byte for byte and refuses when the contract changed or the task is done.

## Integrations

| Layer | Works with | Set up with |
| --- | --- | --- |
| Everything below at once | the agents you choose | `ari install` |
| Instructions | every agent that reads `AGENTS.md` | `ari init` |
| Self-description | every agent with a shell | `ari --help --json` |
| Git hooks | every agent and person | `ari hooks install --agent git` (`pre-commit` runs `ari scope --staged`, `pre-push` runs `ari verify`) |
| CI | everything merged | `ari verify --base <ref>` as a required check, on a checkout with the full history |
| Agent hooks | Claude Code, Codex CLI, Gemini CLI; Cursor and GitHub Copilot CLI in part | `ari hooks install --agent <name>` |
| MCP tools | Claude Code, Codex CLI, Gemini CLI, Cursor | `ari mcp install --agent <name>` registers `ari mcp serve`; fifteen tools, among them `ari_snapshot`, `ari_snapshot_list` and `ari_snapshot_show` |
| Skills | Claude Code, Codex CLI, Gemini CLI, Cursor | `ari skills install --agent <name>` writes six skills that load on demand, and a seventh for Claude Code only; `ari skills list` shows which are current |
| Headless runs | agents with a non-interactive mode | `ari agents add <preset>`, then `ari run`, with `routing` choosing the agent per stage |
| Review agents | agents with a read-only mode | `ari review`, and `review.agent` for the `review` gate |
| Snapshots | every agent with a shell | `ari snapshot`; also saved before a compaction (the `pre-compact` hook), after `ari approve` and when `ari done` advances a stage, unless `snapshots.auto` is `false` |

Agent hooks give early feedback: they deny edits and plain shell writes outside the scope, inside locked files or to ari's own records, refuse `ari approve`, `ari trust`, `ari setup`, `ari uninstall` and commits that skip git hooks, keep the agent working until `ari done` has passed, and load the context pack when a session starts (with no active task, a short brief of the tasks that can start, the latest snapshot and the project's constraints and decisions, up to `context.briefBytes`; `hooks.brief` turns it off). The shell hook catches common mistakes. It [does not resolve shell code](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/docs/design.md#what-the-shell-hook-is-for), so an agent can get past it; `ari done`, `ari verify`, the git hooks and CI decide. `ari hooks uninstall --agent <name>` removes the hooks again. Ariadne never adds permission-bypass flags to an agent command.

The MCP server gives the loop to agents as tools (`ari_next`, `ari_check`, `ari_done`, `ari_snapshot` and more) that return the same JSON documents as the commands; approving, amending, resolving and restoring a snapshot stay with people. Six skills load on demand by their descriptions: `ariadne` (the loop and the gates, whenever a repository has `.ari/`), `ariadne-design`, `ariadne-contract`, `ariadne-implement`, `ariadne-review` and `ariadne-memory`. The seventh, `ariadne-setup`, is for people: its front matter carries `disable-model-invocation: true`, so Claude Code keeps it out of the model's list and runs it only when a person types `/ariadne-setup`. Claude Code is the one agent for which ari knows that key is honoured, so ari writes this skill for Claude Code alone; an install from before it existed reports it as missing until `ari skills install --agent claude` runs again. A skill is text that guides an agent and an agent may ignore it; the gates, the ledgers and the MCP tools are what is deterministic. Approving, amending, resolving and trusting stay with people, and so does restoring a snapshot over an approved design.

Every command that reports data accepts the global `--json` flag and then writes exactly one JSON document to stdout. Exit code 1 means a failure, including failing gates; exit code 2 means a usage error such as an unknown option.

## Agents and review

`ari agents add` writes an agent from a preset with least-privilege, non-interactive flags, and `routing` decides who works on which stage. Here Claude Code implements, Codex reviews on another model, and Gemini CLI gives a second opinion:

```sh
ari agents add claude
ari agents add codex --role review --model gpt-5.5
ari agents add gemini --role review
```

```json
{
  "routing": { "default": "claude", "review": "gemini" },
  "review": { "command": null, "agent": "codex" }
}
```

`ari run` then drives a task with Claude Code, the `review` gate (as in the `sdlc` pack's review stage) asks Codex, and `ari review` asks Gemini CLI for its verdict without recording anything. A review agent works in a temporary copy of the change and must answer one JSON verdict; anything else, a timeout or a changed file fails the review. The copy is prepared so that the change does not configure the reviewer: project settings, hooks, MCP servers and skills carry the suffix `.ari-withheld` there and stay readable, `.env` and `.env.*` files are left out, and instruction files that the change touches, files that they import with `@` and package manager or runtime settings files such as `.npmrc` and `bunfig.toml` are as at the task's base. See [what the review copy holds](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/docs/reference.md#what-the-review-copy-holds).

A review can also see what [Argus](https://github.com/r5n-labs/clis/blob/develop/packages/argus/README.md) flags. Set `review.argus` to the path of an argus config that lives outside the repository, and the prompt gains a section "Candidates from a decision model (not verified defects)" with the answers that argus flagged in the files of the change, most confident first and cut to a byte cap. They are leads for the reviewer, never a verdict: the answer format and the fail-closed rules do not change, and if argus is missing or fails, the review runs without the section and says why. `mode: "cached"` (the default) reads answers that argus already holds and sends nothing anywhere; `mode: "run"` lets argus ask its model about the changed files, which sends their source to the model endpoint. `ari review --argus` insists on it and `--no-argus` skips it. With `review.argus.verdicts` (or `--argus-verdicts`) each candidate also gets a short ID, and the reviewer may answer the leads that it checked with `confirmed`, `false_positive`, `deferred` or `uncertain` and a rationale; ari sends only those explicit answers to `argus report verify`, never changes its own verdict because of them and leaves every unanswered candidate unreviewed. Ari starts `argus run --dry-run` and `argus report verify`, so use it with argus 0.7 or later and upgrade both together: an older ari starts `argus check`, which argus 0.7 rejects with exit 2, and this ari fails against argus 0.6 on the unknown `--dry-run` option. See [the command reference](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/docs/reference.md#argus-candidates-as-evidence).

An agent starts with a small base environment (`HOME`, `PATH` and the locale, terminal and `XDG_*` variables) plus the variables that its `env` names, so name an API key there: `"env": ["ANTHROPIC_API_KEY"]`. `"inheritEnv": true` passes everything instead and is an explicit choice.

## Trust

`.ari/config.json` and the project packs in `.ari/packs/` can start processes: agent commands, `review.command`, `review.argus`, `regression.setup` and `command` gates. Like direnv with an `.envrc`, ari starts them only after you trust them on this machine: `ari trust` shows the exact commands and records the SHA-256 of that configuration in `~/.ari/trust/`, and any change to those commands asks again. In CI, set `ARI_TRUST_CONFIG=1` for a repository that you control. Reading commands, `ari verify`, the git and agent hooks, the MCP read tools and gates that only run a contract's checks never need it. `ari init`, `ari install` and `ari agents add` keep trust for the configuration that they write themselves. See [the command reference](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/docs/reference.md#trust) and the [security policy](https://github.com/r5n-labs/clis/blob/develop/SECURITY.md).

## Documentation

- [Command reference](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/docs/reference.md): every command, its options, JSON output, exit codes and the hook adapters
- [Design](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/docs/design.md): contracts, gates, packs, memory and verification in detail

The `checks` and `invariants` of a task contract are shell commands from the repository, run with the same trust as package scripts, and the trust record does not cover them. Review a repository's `.ari/` before running `ari done` inside it. To report a vulnerability, read the [security policy](https://github.com/r5n-labs/clis/blob/develop/SECURITY.md).

## Licence

[Apache 2.0](LICENSE).
