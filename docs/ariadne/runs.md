# Running agents

[Ariadne](../../pkg/ariadne/README.md) / Running agents

ari can start agents itself: to work on one task, to go through every ready task while you do something else, and to review a change. This guide sets that up step by step. The [command reference](reference.md#agents) has every setting, state and error, and [the design](design.md#unattended-runs) says how a run survives crashes.

## Configure the agents

`ari agents add` writes an agent from a preset into `.ari/config.json`, with non-interactive flags that grant as little as its job needs. The presets are `claude` (Claude Code), `codex` (Codex CLI), `gemini` (Gemini CLI), `opencode` (OpenCode, for tasks only, because it has [no read-only mode](reference.md#the-opencode-preset) for a reviewer) and `antigravity` (Antigravity CLI, whose [commands you allow yourself](reference.md#the-antigravity-preset)). Gemini CLI serves no personal account since 18 June 2026, only paid API keys and Standard and Enterprise licences.

```sh
ari agents add claude
ari agents add codex --role review --model gpt-5.5
ari agents add gemini --role review
```

`routing` says who works on which stage, and `review.agent` who judges in the `review` gate:

```json
{
  "routing": { "default": "claude", "stages": { "red": "claude:opus" }, "review": "gemini" },
  "review": { "command": null, "agent": "codex" }
}
```

Here Claude Code implements, on another model in the stage `red`; Codex reviews in the `review` stage of `sdlc` and `feature`; and `ari review` asks Gemini CLI for a second opinion and records nothing.

- An agent gets a small environment: `HOME`, `PATH`, the locale and terminal variables and the `XDG_*` directories. Name any other variable that it needs, such as an API key, in its entry: `"env": ["ANTHROPIC_API_KEY"]`. `ari agents list` shows names only, never values.
- Each agent needs its own sign-in and its own rules for the commands that it may run. ari never adds a flag that bypasses permissions by itself, and a headless agent cannot ask you. Only `ari agents add opencode` takes [`--auto`](reference.md#the-opencode-preset), and ari starts that agent once you have trusted it yourself. The same place says when `--service`, for many workers at once, is worth it.
- ari starts these commands only after you have [trusted](reference.md#trust) them: `ari approve --config` shows them, `ari approve --config --yes` records your trust on this machine.

[Agent configuration](reference.md#agent-configuration) lists every key.

## Reviews

A review agent works in a temporary copy of the change and answers with one verdict: `pass`, `fail`, or `escalate` with a question for a person. Everything else, such as a timeout, a changed file or an answer in another form, is no verdict: `ari done` then reports `unavailable` and spends no attempt. After a `fail` the same change keeps its verdict, so a reviewer is not asked again until it passes.

The change cannot configure its own reviewer. In the copy, project settings, hooks, MCP servers and skills of the agents are renamed, `.env` files are left out, and the instruction and launcher files that the change touches are as they were at the start of the task. [What the review copy holds](reference.md#what-the-review-copy-holds) lists them. A slow review needs a higher [`review.timeoutSeconds`](reference.md#the-reviews-time-limit).

With `review.argus` the reviewer also sees what [Argus](../../pkg/argus/README.md) flagged in the changed files, as leads and never as a verdict. Use argus 0.7 or later. See [Argus candidates as evidence](reference.md#argus-candidates-as-evidence) here and [the same from the side of Argus](../argus/ariadne.md).

## Drive one task

```sh
ari run --task add-login
```

`ari run` gives the agent the context pack and the instruction of the stage, waits for it to stop, runs `ari done` itself and starts the next turn, with the failures if there were any. It ends when the task is `done`, `blocked` with a question, `waiting` for your approval, or `unavailable` because the agent gave no result even after the retries. Every prompt ends with [a block](reference.md#ari-run---agent-name---model-model---task-id----all----report-json) that tells the agent that nobody is watching, that it must stay in the scope, and how to ask a person.

Three settings tune a run: `run.turnTimeoutSeconds` (3600) bounds one turn, `run.retries` (2) says how often a turn without a result is repeated, and `run.retryDelaySeconds` (60) is the wait before that. While a run drives an agent, `ari approve` and the other commands that only people run refuse to work for it.

## Work through every ready task

`ari run --all` takes every ready task, gives each its own worktree in `.ari-worktrees/<id>` on its own branch `ari/task/<id>`, drives it as above, commits it, rebases it onto the integration branch `ari/integration`, runs its checks again on the combined tree and then moves that branch forward.

Your checkout's branch, index and files never change. ari never pushes, fetches or opens a pull request.

### Before the first run

1. **Install packages in each worktree.** A new worktree has no `node_modules` or other ignored files. Name the commands that prepare it, and any ignored file that it needs:

   ```json
   { "run": { "setup": [["npm", "ci"]], "copy": [".env.local"] } }
   ```

   `ari install --run-setup "npm ci"` writes one such command for you. A setup command must leave only files that git ignores. When one fails, only that task is skipped, and it starts afresh once you have fixed the command. With `git submodule update --init` among them, ari leaves each finished worktree for you to remove, because git removes a worktree with submodules only with `--force`; the report lists it under `kept` with the commands.
2. **Trust the commands** with `ari approve --config` and `ari approve --config --yes`. Setup commands are part of what you trust.
3. **Commit the configuration and the tasks.** A run reads both from the branch and not from your working tree. For each task, run `ari task <id> --ready` and commit `.ari/tasks/<id>.md` and `.ari/tasks/<id>.json`. If `ari/integration` holds work that you have not merged, merge it first. The report lists ready tasks that are not on the branch under `notOnBranch`.
4. **Let the agents trust the new directories.** ari never grants this. For Gemini CLI, set `GEMINI_CLI_TRUST_WORKSPACE=true` where you start `ari run --all` and list the name in the agent's `env`. For Codex, trust the location of the worktrees in its project trust. Antigravity CLI needs nothing, because it asks for no trust with `-p`.

`run.worktrees` puts the worktrees elsewhere and `run.branch` names another integration branch. Do not use `.claude/worktrees`, because Claude Code treats that directory as its own.

### Run it, and take the result

```sh
ari run --all                  # take every ready task through its worktree
ari run --report               # what happened and what waits for you, also while a run is going
git merge ari/integration      # when you want the work
ari memory --sleep             # consolidate the memory after the merge
```

A finished task is one commit on `ari/integration`, and CI checks it like any other with [`ari verify --base <ref>`](setup.md#ci). No task in a run consolidates the project's memory, so do that after the merge, as a commit of its own.

`ari run --all --workers 2` works on two tasks at once, and `run.workers` sets that for good. Tasks whose scopes or locks can meet, such as two tasks that both claim `src/app/**`, still run one after another, and every task is integrated on its own. See [Parallel workers](reference.md#parallel-workers).

A file that several tasks change, such as a shared `README.md`, belongs in the `scope` of each of them: then they run one after another, and each starts from the work of the one before it. `lock` says that a file must stay as it is. A task cannot change a file that it locks, a task with that file in its `scope` waits for it or goes first, and tasks that only lock the file run side by side.

`ari run --all --watch` keeps going when the queue is empty: it looks every minute whether there is new work, such as a commit with ready tasks, an approval or an answer. It runs in your terminal until you press Ctrl-C. See [Watching for new work](reference.md#watching-for-new-work).

### When a task waits for you

The work and the record that you decide on lie in the worktree of the task, so go there, look at the files, and decide:

```sh
cd .ari-worktrees/add-login
git diff ari/integration
ari approve add-login                      # approve a stage
ari approve add-login --answer "Use v2"    # answer a question
```

Then run `ari run --all` again; it goes on where the task stopped. The report prints each such command with its worktree. `ari approve` without an id lists what waits in all worktrees, and [you can decide it together](tasks.md#agents-write-people-decide).

For everything else that needs a person, such as a rebase conflict, a check that fails on the combined tree, a refused commit or a process that outlived the run, the `reason` in the report names the cause and the command. [What a person does](reference.md#what-a-person-does) lists every state.

### When something goes wrong

- **One task cannot stop the others.** A failure that belongs to one task leaves it `skipped` or `unavailable`, and the queue goes on. After two such runs in a row the task is blocked with a question that names the cause and the log.
- **The queue stops** only when the agent cannot start at all or two tasks end `unavailable` in one run.
- **Ctrl-C is safe.** Nothing that it stopped counts as a failure, and the next run resumes each task.
- **A run that was killed** is picked up by the next one. It stops only processes that it can prove ari started, and it never judges the half-finished work of a turn: the agent gets another turn and is told that the last one was interrupted.
- **If you finish the work yourself**, run `ari done` in the worktree, and the next run commits and integrates it.

`ari doctor` reports what runs have left behind. The rules are in [Unattended runs](reference.md#unattended-runs) and [How a lease moves on](reference.md#how-a-lease-moves-on).

## Hear about it

`run.notify` names a command that gets one JSON event on standard input when a task waits for you, is blocked, integrated or stuck, and when the run ends:

```json
{ "run": { "notify": { "command": ["sh", "-c", "cat >> \"$HOME/ari-events.jsonl\""], "env": ["CHAT_TOKEN"], "timeoutSeconds": 10 } } }
```

`env` names the variables that the command needs, and the command is one that you have to trust. An event that could not be delivered is sent again later, so the command can see one twice. An event holds absolute paths and text that agents wrote, so escape it before you post it to a chat. [Notifications](reference.md#notifications) has the format of the events.

## Logs, time and cost

Every agent process of a run has its own log below `.git/ari/run/logs/<run>/`; those of the newest 20 runs are kept. The report adds the number of turns, the time and, when the agent reports them, the tokens and the cost:

```text
add-login: integrated
  2 turn(s), 6m 52s of agent time, 58200 input and 3400 output tokens, about $0.42 by the agent's estimate; log .git/ari/run/logs/20261209T120000000Z/add-login-3-review.log
```

For tokens and cost, name a parser for the output of the agent in `run.usage`, and give the agent the option that prints it. Use a separate entry for this, never the one that `review.agent` names, because the output of a reviewer must stay a verdict:

```json
{
  "agents": {
    "claude-usage": { "command": ["claude", "-p", "{prompt}", "--permission-mode", "acceptEdits", "--output-format", "json"], "roles": ["task"] }
  },
  "routing": { "default": "claude-usage" },
  "run": { "usage": { "claude-usage": "claude-json" } }
}
```

[The run ledger](reference.md#the-run-ledger) lists the parsers and the files.
