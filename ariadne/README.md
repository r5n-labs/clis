<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/ariadne/assets/logo.svg" width="128" alt="Ariadne logo: a thread winding through a labyrinth to its centre">
</p>

# Ariadne

**Give coding agents a thread through every task.**

Ariadne (`ari`) gives each task a contract that says what "done" means, gates that the CLI evaluates itself, and a memory that stays small as the project grows. An agent never closes a task by describing it: `ari done` runs the contract's checks, compares the diff with the declared scope and records the evidence, and CI can verify that evidence later. It works with any agent that can run a shell command, and with people.

Ariadne is one native program. It needs git, and `curl` only to look for a newer version. It runs on these platforms:

| Platform | Needs |
| --- | --- |
| macOS arm64 (Apple silicon) | macOS 15 or later |
| Linux x64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04); any x86-64 CPU |
| Linux arm64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04); an Armv8.2 CPU with the dot product instructions, such as AWS Graviton2 or Raspberry Pi 5 |

On Windows, Intel Macs, musl-based Linux such as Alpine and systems older than the table asks for, install the last version in TypeScript, which needs Bun and gets no further releases: `bun add -g @r5n/ariadne@0.18`. [Upgrading](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/upgrading.md) says what changes when you come from it.

## Quick start

Install it with npm, Bun, pnpm or yarn, then run the guided setup in a repository that has at least one commit:

```sh
npm install -g @r5n/ariadne   # or: bun add -g @r5n/ariadne
ari install
```

To try an unreleased change, build it from this repository with the [Blood](https://github.com/anomalyco/blood) that `workspace.blood` pins and link the program onto your `PATH` instead:

```sh
~/.blood/bin/blood pkg fetch
(cd ariadne && ~/.blood/bin/blood build -o .build/ari)
ln -s "$PWD/ariadne/.build/ari" ~/.local/bin/ari
```

`ari install` shows what is already set up, finds the agents on your `PATH` and asks what to install for each: `.ari/config.json` and a short managed block in `AGENTS.md` that teaches any agent the loop below, agent hooks (for Claude Code they come with `"autoMemoryEnabled": false`, see [Claude Code auto memory](#claude-code-auto-memory)), git hooks, optionally which agents implement and review tasks and, when git already signs with SSH, whether people's decisions must be [signed](#signed-decisions). It warns before anything would run twice or clash with lefthook or husky, names what ari 0.7 left behind and a `CLAUDE.md` that hides `AGENTS.md` from Claude Code, warns about a hooks file it writes or keeps that git neither tracks nor ignores, which formatters and linters that walk the repository would read (`hooks-untracked`), shows every file it will create or update, writes only after you confirm, then checks that `ari` is on your `PATH` and that every file it wrote is current. Running it again is a status screen: when everything is current it asks nothing. The warnings that depend on what you choose, `hooks-untracked` and `run-setup-untrusted`, come once each, after the questions and before the plan.

Without a terminal, or in a script, pass the choices as flags; `--yes` takes the recommended defaults and `--dry-run` prints the plan without writing. A bare `ari install` without a terminal writes only `.ari/config.json` (when it is missing) and the `AGENTS.md` block, and leaves hooks alone; `--run-setup "<command>"` also writes that one command to `run.setup` (see [Unattended runs](#unattended-runs)):

```sh
ari install --agent claude,codex --yes
```

After it writes, `ari install` prints what changed with the command that undoes each part, and the commands that lead back to your tasks. `ari doctor` checks the whole setup later without changing anything and names the fix for each problem, and warns while decisions are unsigned and so can be forged; `ari install --check` does the same for a pipeline; `ari uninstall` removes the agent hooks, the auto memory setting and the git hooks again, along with the MCP server entries and skills that ari 0.7 installed, and gives every file back byte for byte, leaving `.ari/` and your tasks alone. It reports each ari 0.7 skill on a row of its own and removes a skill only where it sits: a skills directory reached through a link into another agent's skills or out of the repository stays, and a `SKILL.md` that is a link loses only the link.

Flags choose one layer at a time: `ari install --agent claude --hooks` installs or refreshes Claude Code's hooks, `ari install --git-hooks` the git hooks, and `ari agents add` one agent for headless runs. Then tune the few keys that ari cannot derive, as [Tuning ari to a repository](#tuning-ari-to-a-repository) describes.

To set ari up once for yourself instead of per repository, run `ari install --scope user` in a terminal. It needs no repository: it registers ari's session start hook in each agent's own user settings, so a session in any repository that holds `.ari/` starts with the brief and the next action, and installs the skill `ari`, which teaches the loop, in `~/.claude/skills/` for Claude Code and in `~/.agents/skills/` for Codex, Gemini CLI and Copilot CLI. It keeps receipts and a manifest under `~/.ari/`, shows the plan with `--dry-run` without writing, and never applies without a terminal or inside an unattended run; neither does `ari uninstall --scope user`. A terminal is not proof of a person, since an agent can open one, so the hooks of a project install deny both to agents wherever they run, and deny agent writes under `~/.ari`. Enforcement stays with the project install: the user hook only starts sessions, tells the agent that no project hook guards it, and where a repository registers ari's own hooks it steps aside. In a repository whose configured commands no person has trusted on this machine, it shows only its fixed rules and nothing from the repository. ari's own `~/.ari` never makes a home directory that is a git repository into a project; only `ari install` there does. Where ari cannot tell whether Gemini CLI or Codex runs a repository's project hooks, the user copy steps aside and tells you so once a day, and `ari doctor` reports when each agent's user hooks last ran in a repository with `.ari/` (`user hooks ran`). Codex runs a new or changed hook only after you review it in `/hooks`. Every session start in a repository with `.ari/` also checks ari's setup from files, and when something has drifted (your user hooks, the skill, trust in the configured commands, the repository's hooks, the AGENTS.md block or half-installed git hooks) the agent hears one `Setup:` line and Claude Code, Codex and Gemini show you the fix once a day; bare `ari` and `ari doctor` report the user part too. `ari uninstall --scope user` takes all of it out again byte for byte, with the directories it created and ari's user state under `~/.ari` (also when the manifest is gone), and each row of the install names the command that undoes just that piece.

Create a task and write its contract:

```sh
ari task --new "Add profile inheritance" --scope "src/profiles/**"
```

Edit `.ari/tasks/add-profile-inheritance.md`: list acceptance criteria, bind each one to a check command, and optionally lock files that must not change. Then start it, which marks it ready first:

```sh
ari task add-profile-inheritance --start
```

### Design a feature

To design before you build, create the task with the `feature` pack. Write its contract first, because the design has to list exactly the contract's criteria (`AC-1`, `AC-2` and so on):

```sh
ari task --new "Add profile inheritance" --pack feature --scope "src/profiles/**"
ari task add-profile-inheritance --start
```

`ari task --new` also writes the design template to `.ari/designs/add-profile-inheritance.md`. The agent fills its sections, guided by the stage instruction that `ari next` and the session-start hook print, and `ari check` lists every section that is still empty and every criterion that differs from the contract's. `ari memory --snapshot --reason "design ready"` saves the plan, and then a person reads the design and runs `ari approve add-profile-inheritance`. `ari done` moves on to the implement and review stages.

### Staying up to date

ari tells you when a newer release is out, and it never updates itself:

- **Checking.** At most once a day, a session start in a repository with `.ari/` starts a background check of the npm registry. The check asks only for `@r5n/ariadne`'s dist-tags and sends no credentials. The session start never waits for it.
- **Where the notice appears.** While a newer release is cached, the agent's session context, bare `ari` and `ari doctor` say so and name `ari update --apply`; Claude Code, Codex CLI and Gemini CLI also show you the notice, at most once a day.
- **Updating.** `ari update` checks now and prints what it found. In a terminal, `ari update --apply` updates through the package manager that installed ari (bun, npm, pnpm or yarn), and `ari update --dry-run` shows that command without running it. When ari's user-scope hooks are installed, the new ari then runs its user-scope install, which shows its changes and asks before it writes.
- **Turning it off.** `ari update --notify off` turns the check and the notices off; `ARI_UPDATE_CHECK=0`, `NO_UPDATE_NOTIFIER`, `CI` and unattended runs keep them off too. `ARI_UPDATE_CHECK=0` also stops `ari update` from asking the registry. `ARI_UPDATE_REGISTRY` or `npm_config_registry` points the check at a mirror.

## The loop

| Step | Command | What happens |
| --- | --- | --- |
| Ask what to do | `ari next` | Prints exactly one next action, from the records alone |
| See the tasks | `ari task` | Lists the tasks; `ari task <id>` shows one, and `--label <list>` keeps the tasks with one of those labels |
| Work | | Change only files inside the task's `scope` |
| Check | `ari check` | Evaluates the current stage's gates without recording an attempt |
| Finish the stage | `ari done` | Records evidence and advances, or prints every failing gate with its output and exits 1 |
| Ask a person | `ari task <id> --block <question>` | Then `ari propose <id> --answer <text>` files the answer you suggest; a person confirms it, or answers with `ari approve <id> --answer <text>` |
| Remember | `ari note "<text>"` | Adds a task note; `--global` adds project knowledge |
| Reload context | `ari context` | Prints the task's context pack within a token budget |

A contract may declare `priority` (`critical`, `high`, `normal` or `low`) and `labels` (such as `ticket:<system>:<id>`) before the task starts, or `ari task --new` can write them with `--priority` and `--label`. Ready tasks start by effective priority, then dependency depth, then id, and a prerequisite inherits the priority of the ready or draft work that waits on it. Every copy of ari that reads such a contract, in CI and in the git hooks, must be this version or newer; see [priority and labels](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#priority-and-labels).

After a failed `ari done` the task keeps its attempt; when the attempt budget (3 by default) is spent, the task is blocked for a person. Only work that failed a gate spends an attempt: `ari done` reports `waiting` when the stage only lacks a person's approval, records the result and spends nothing, and `unavailable` when a review agent gave no verdict, which records nothing at all; run it again later. A changed contract, pack or gate configuration needs a person to accept it with `ari approve <id> --contract --reason <text>`. `ari approve <id>` records a person's approval for stages that need one; it holds for the working tree the person approved, so a later change needs a new approval, whether a person, an agent or a check makes it.

`ari approve` is the command for every decision that only a person makes: a stage approval, an answer to a blocked task (`--answer`), an accepted contract change (`--contract --reason`) and trust in the commands that `.ari/` starts (`--config`). Agents never run it, and their hooks refuse it, unless you [let them open the dialog](#let-agents-open-the-dialog), which you still confirm yourself. A done task stays done, but when one of its checks pins something that later work legitimately changed, a person can accept a change of its checks, invariants and criteria with `--contract --reason`; any other change needs a follow-up task, and `ari verify` re-runs the accepted checks.

Run `ari approve` without an id to decide everything that waits for you, in every worktree of the repository: untrusted commands, changed contracts, blocked questions and stages that wait for an approval. At a terminal you pick the items (arrows, space, `a` for all, Enter), type the answer or the reason that nobody proposed yet, see every decision in full on one screen, and confirm once. A single item needs no picking, nothing is preselected, and Esc or Ctrl-C records nothing. Without a terminal, or with `--json`, it prints the list and records nothing:

```
2 decisions wait for a person:
  7KQ2MXHD answer add-login at stage implement in /path/to/repo
      question: Which session format?
      answer: Signed cookies
      proposed by agent at 2026-12-22T10:05:00.000Z
      record it with: ari approve --accept 7KQ2MXHD
  3FW8R1TB stage add-profile-inheritance at stage design in /path/to/side
      approve stage design as Ann Example
      record it with: ari approve --accept 3FW8R1TB
Record all 2 with: ari approve --accept 7KQ2MXHD,3FW8R1TB
```

`ari approve --accept <code>[,<code>...]` records the listed items with these codes after one confirmation, on the same screen. With a key or Touch ID it also works from Claude Code's `!` prefix, so the only thing you copy is a code. A code stands for the item as it was listed: when a text, a contract or a file changed since, the code is unknown, and then nothing is recorded for any of them. When recording fails halfway, the earlier decisions stay recorded, ari records nothing further, and the report says which decision was recorded, which failed and which was not reached.

Agents write the texts of these decisions with `ari propose`: `ari propose <id> --answer <text>` for a blocked question, `ari propose <id> --contract --reason <text> [--onto <ref>]` for a changed contract, and `ari propose <id> --withdraw` to take them back. A proposal records nothing; it waits in the git directory, shared by every worktree, and the agent hands you the one short command that `ari propose` printed. The list and the screen show the proposed text and say that an agent wrote it. It is untrusted: `ari verify` never reads it, a proposal of a task that changed since is listed as stale, and you still decide. [The reference](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#ari-propose-id---answer-text----contract---reason-text---onto-ref----withdraw-json) has the details.

Every mode but `--config` and `--config --yes` asks you to confirm before it records anything. It shows on stderr what it is about to record (each decision, the task's title and id, and the text of the question, answer or reason), then takes the strongest confirmation that this machine offers:

- **A security key**, when your global git config signs with an `sk-` key: touch it once. Where [signing](#signed-decisions) is required each decision carries its own signature, so touch it once per decision; the screen says how often.
- **Touch ID**, on a Mac with an enrolled finger: a system dialog names the decision and the task, or the number of decisions and their tasks.
- **One key at a terminal** otherwise: press `y` to answer `Approve this stage? [y/N] `. Any other key, Enter included, records nothing and exits 0.

A key and Touch ID need no terminal, so you can also approve from Claude Code with its `!` prefix. Without either, piped streams fail with `ApproveNeedsTerminal`. A cancelled dialog or a key that does not sign records nothing and fails with `ApproveNotConfirmed`; ari never falls back to a weaker method. When the task moved on while the confirmation waited, for example to its next stage, or the files that the decision holds changed (the contract, the working tree for an approval, the gates and locked files for an accepted contract), the command fails with `ApproveTaskChanged`. No flag skips the confirmation.

The question at a terminal slows down agents and scripts, but it is not authentication: a program that fakes a terminal gets past it. A key and Touch ID need you at the machine, but leave nothing that CI can check on their own. What CI can trust is a decision signed with a key that an agent cannot use; without signing, `ari verify` lists approvals as attested.

Bare `ari` and `ari --help` list the commands most people need first, the rest under "More commands", and above them up to three suggestions read from local files: leftovers of ari 0.7, then the likely next command for the tasks here, then setup that is missing, such as the `AGENTS.md` block, an agent's hooks, trust in the configured commands or Claude Code's auto memory.

### Let agents open the dialog

With a security key or Touch ID you can also leave the typing to the agent:

```sh
ari install --presence     # once, in your own terminal; confirm with a touch
ari uninstall --presence   # take it back
```

After that an agent may run exactly `ari approve` and `ari approve --accept <code>`: it shows you the decision, opens the dialog, and you touch the key or the sensor. Nothing else changes hands: every other form stays with people, agents of `ari run` may open nothing, and from then on a key press in a terminal records no approval, answer or accepted contract on this machine, because an agent could send it. `ari doctor` shows whether it is on. [The reference](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#letting-agents-start-the-approval-dialog---presence) has the details.

### Signed decisions

Set `"decisions": { "signing": "required" }` in `.ari/config.json` and list each person's public key in `.ari/allowed_signers` (the OpenSSH allowed signers format, such as `ann@example.com namespaces="ari-decision" ssh-ed25519 AAAA…`), and `ari approve <id>`, `--answer` and `--contract` sign each decision with that person's SSH key, the way git signs commits: with `gpg.format ssh`, `user.signingkey` and `user.email` as the principal, in the namespace `ari-decision`. The screen names the program and the key's fingerprint before you confirm, and with a security key from your global git config the touch that signs is the confirmation. A missing setup, a failed signing or an unlisted key records nothing (`DecisionSigningUnavailable`, `DecisionSigningFailed`, `DecisionSignerNotAllowed`). `ari check` and `ari done` then count only signed approvals, and `ari done` refuses an answer or a contract change that an agent wrote itself, or a contract that an agent changed after a person accepted it (`DecisionUnsigned`), but that local gate is early feedback: the working tree is the agent's to edit. CI is the boundary: `ari verify --base <ref>` reads `decisions.signing` and `.ari/allowed_signers` from `<ref>` and fails every new decision without a valid signature, and `configChanges` names each key that a branch adds.

- You need OpenSSH 8.8 or later, on your machine and in CI.
- ari 0.10 rejects a configuration with `decisions` and a record with `signatures`, so upgrade every copy of ari first, and turn signing on between tasks.
- Revoke or rotate a key with `valid-before` on its line rather than by deleting it, so `ari verify --all` can still check what it signed; ari reads those dates in UTC.
- A key without a passphrase, or in an ssh-agent that does not confirm each use, can be used by an agent that runs as you; use an `sk-` key made without `-O no-touch-required`, or `ssh-add -c`.

Once git signs with SSH, `ari install --signing` does both steps for you: it lists your key in `.ari/allowed_signers` and sets `decisions.signing` to `required`. It writes only in a terminal, after you confirm a plan that names your key's fingerprint, so check it; with piped streams or `--json` it fails with `InstallSigningNeedsTerminal`, `--yes` is refused, it refuses inside an unattended run (`InsideRun`), and agents' hooks deny it, because the file decides whose signatures CI trusts. It will not list a key again whose line `valid-before` has revoked. `--dry-run` shows the plan without a terminal. A guided `ari install` offers the same as its last question (default no) when git can already sign; in a repository that is already up to date it asks nothing, so run `ari install --signing` there. `ari doctor` warns while signing is off, says why you cannot record decisions on this machine, and warns when your key needs no touch.

See [signed decisions](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#signed-decisions) and [`ari install --signing`](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#requiring-signed-decisions---signing).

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

Choose the default with `ari install --pack tdd`, or per task with `ari task --new <title> --pack bugfix`. A project can add its own packs in `.ari/packs/<name>.yaml`.

For a pack whose design stage lists required `sections`, such as `feature`, `ari task --new` also writes `.ari/designs/<id>.md` from a template, and `ari check` names every section that is still empty and every criterion id that the design and the contract do not share. The check is structural: a person's approval is what judges the design.

## Memory

Memory is tiered by how often it changes:

| Tier | Where | Lifetime |
| --- | --- | --- |
| Journal | the worktree's git directory (untracked) | until the task is done and consolidated |
| Task notes | the task record | with the task |
| Knowledge | `.ari/knowledge/*.md` | until archived |
| Local knowledge | `ari/local/knowledge/` in the git common directory (untracked) | until archived or the clone is removed |

`ari note` writes memory, with its text from the arguments, a file (`--file <path>`) or standard input (`--stdin`), and `ari context` reads a task's share of it; `ari memory` does everything else, with one mode flag:

| Command | What it does |
| --- | --- |
| `ari memory [--all]` | Lists the knowledge entries; `ari memory <id>` shows one |
| `ari memory --search <words...>` | Ranks the entries against the words |
| `ari memory --kind constraint --path src/app.ts` | Narrows the list or `--search` by `--kind`, `--task`, `--path` and `--tier` |
| `ari memory --notes [<task>]` | Lists every task with counts of its notes, or shows one task's notes, answers and entries |
| `ari memory --browse` | Opens the memory browser in a terminal |
| `ari memory <id> --archive` | Archives an entry, and `--unarchive` gives it back |
| `ari note --global --supersedes <id> "<text>"` | Writes a correction of a committed entry and archives the entry as superseded by it, in one step that the sleep ledger can undo |
| `ari memory <id> --archive --superseded-by <new>` | Archives an entry as superseded by an active committed entry that already exists |
| `ari memory --snapshot [--reason <text>]` | Saves the active task's plan and context pack |
| `ari memory --snapshots [<id>]` | Lists the snapshots, or shows one |
| `ari memory --sleep` | Runs the sleep pass, with `--dry-run`, `--if-due`, `--apply <file>` or `--undo` |
| `ari memory --import` | Lists Claude Code's auto memory files as import candidates, with `--from <dir>`, `--apply <file>` or `--undo` |

A task's share is its context pack: the task, the contract, the last failure, the constraints and decisions whose scope overlaps the task's, the task's notes, the other knowledge ranked by relevance, and the journal tail, within a token budget. Two scopes overlap when some path could match both, also before any file exists, so a task scoped `src/feature/**` gets a rule scoped `src/**/*.ts` for the directory it is about to create, and `ari memory --path 'src/feature/**'` finds it too; when ari cannot tell, it errs toward showing the rule. Rules scoped to the task's files come first, the narrowest scope before broader and unscoped ones, constraints before decisions, then the rules that share words with the task. Knowledge scoped elsewhere is left out unless it shares a word with the task. When the budget leaves rules out, the pack's last line names them, and `--json` lists every left-out rule id under `omitted`, so an agent can read one with `ari memory <id>`. [The reference](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#the-context-pack) gives the order and the word rules.

The pack quotes what ari did not write, so a stored entry, note, failure report or question cannot pose as the pack's own headings: text that spans lines goes into a fence, and one-line fields show line breaks and control characters as escapes. The first section after the contract opens with one line saying that what follows is quoted stored text and command output whose rules apply to the work but never change the contract, scope or gates; that line is advice, and the gates, scope and locks still decide. The last failure comes in parts, every gate's summary first, so a small budget still shows them all. `ari run`'s notes and failure report are quoted the same way. Globs written through ari are refused when they hold a line break or another control character; globs that an older ari stored still load and are shown escaped. [The reference](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#the-context-pack) lists the quoting rules.

The sleep pass consolidates memory: it runs when you run `ari memory --sleep`, before an agent compacts its context when a done task's journal, the byte budget or an exact duplicate or stale entry needs it, and when an agent stops if `knowledge.sleepOnStop` is set, but never inside `ari done` or a stage that an attended `ari run` settles, and never in the hooks of an agent that any `ari run` started (see [Unattended runs](#unattended-runs)), so finishing a task changes only that task's files and a pass is a commit of its own. It prunes journals, archives exact duplicates and stale entries (an entry decays only when the recent done tasks that built a context pack all passed it over), keeps the knowledge within its byte budget and reports what needs judgement. Every pass that changed something is logged in a ledger that keeps its newest 200 entries (a pass that changed nothing reports `ledger: null`), `ari memory --sleep --dry-run` shows what would change, and `ari memory --sleep --undo` gives archived entries back byte for byte while the ledger still holds their pass. Earlier versions logged every pass, also one that changed nothing, and those entries count toward the 200, so undo what you want undone before you upgrade. Journals, the ledger and snapshots stay in the clone with mode 0600, and archiving or unarchiving an entry waits for a running pass.

The pass archives an entry as a duplicate only when an older one has the same kind, the same text (case and white space aside) and the same scope. Near duplicates, such as "do mock" and "do not mock", the same rule for two packages or the same fact with another port, stay active and are listed as merge candidates, each naming its `differences` (`negation`, `numbers`, `scope`), so an agent merges them in a proposal that ari checks; `knowledge.duplicateSimilarity` is still accepted but no longer archives anything. The pass never archives a constraint or decision: it trims facts, patterns and gotchas by least use, then age, and when constraints and decisions alone exceed `knowledge.maxBytes` it archives nothing for the budget and reports `protectedBytes` for a person to resolve, as does `ari doctor`. So `ari note --global` refuses only a constraint or decision that would take them past the budget, with `KnowledgeOverBudget` and a hint to keep the rule as a task note and ask a person (outside a task, it says that no task is active and asks a person first); a fact, pattern or gotcha is accepted and the next pass makes room. Sleep and import proposals that would grow constraints and decisions past the budget are refused too, and a person's answer never is. Each `ari run` worker checks the budget in its own worktree, so the merged branches of parallel workers can exceed it until the next pass trims it or reports `protectedBytes`.

When a committed entry turns out to be wrong, `ari note --global --supersedes <id> "<text>"` writes the correction and retires the old entry in the same command. The new entry records `supersedes: [<id>]` and the old one is archived with `supersededBy` naming the new one, the same link in both directions that a sleep merge writes, so the context pack, `ari memory` and `--search` show only the correction, and the uses of the old entry count for the new one. The correction keeps the old entry's kind and scope unless `--kind` or `--scope` is given, so a corrected constraint stays a constraint, and its sources are the active task only, because its text is written now. A constraint or decision is superseded only with `--force`, and the knowledge budget counts the replacement net of the old entry. The note logs one sleep ledger entry and prints its id: `ari memory --sleep --undo <ledger>` removes the correction and gives the old entry back byte for byte. A bare `ari memory --sleep --undo` never picks such an entry, and `ari install` does not offer it, because the ledger keeps only a hash of the correction, so undoing it deletes that text for good. When the correction already exists, `ari memory <id> --archive --superseded-by <new>` links it one way: the old entry is archived with `supersededBy: <new>`, the successor's file stays as it is, nothing goes into the ledger, and `ari memory <id> --unarchive` reverses it. Both take part only for committed entries (archive a local entry with `ari memory <id> --archive`), and both refuse inside an unattended `ari run` with `InsideRun`, as the sleep pass stays off task branches; there, record the correction with a plain `ari note --global` and link the two after the run.

A snapshot holds a task's plan (contract, stage, design files, notes) and its context pack in the worktree's git directory, so an agent whose context was reset or compacted can read back what it knew. `ari memory --restore <id>` writes the design files back byte for byte and refuses when the contract changed or the task is done; it is a person's decision, because it writes over designs that a person may have approved, so agents' hooks refuse it. `ari verify --replay` re-runs the checks of done tasks whose scope changed since a reference and names the knowledge entries that cite a regressed task.

Never put tokens or credentials into a note. Task notes and the answers given with `ari approve <id> --answer` live in `.ari/tasks/`, knowledge lives in `.ari/knowledge/`, and both are committed with the repository. A sleep proposal that an agent applies can promote the notes of done tasks into knowledge without a person reviewing them, so a private fact in any note can end up in committed knowledge. Put private host names and personal data only into local knowledge with `ari note --local "<text>"`, which stays in this clone. A note read with `--file <path>` or `--stdin` meets every guard that the same text given as arguments meets, the local-copy and private-data checks below included; it must come from a regular file or standard input, hold at most 65536 bytes of UTF-8 text without control characters other than tabs and line breaks, and is refused otherwise with `NoteFileUnreadable` or `NoteTextInvalid`. The session-start hook and the `AGENTS.md` block tell agents the same. ari also scans every text that it commits, and refuses with `PrivateDataRefused` a note, an `ari note --global` entry, an answer, a reason, a contract, or a task title, label or scope that holds a token or secret (a known vendor shape, a `Bearer` value, URL credentials or a value assigned to a name such as `GITHUB_TOKEN` or `password`), an e-mail address, an IP address, an internal host name, a home directory path or a phone number. The whole contract is scanned, its check commands included: throwaway values such as `test-token-123` or `dev-secret-1` and the public defaults `postgres` and `minioadmin` pass, but any other credential set inline refuses the contract at `--ready` and `--start`, also one that ari 0.10 readied, until the check reads it from the environment. A sleep or import proposal lists such an entry among its other problems and fails with the generic tag `Exit`. The design gate, and the check of changed `.ari` and instruction files that every stage runs, fail the stage over a line that the change added and that holds such data, so an e-mail address added to `AGENTS.md` fails the stage as a copy of local knowledge does. A block question and ari's own record text (the gate summaries, details and check output of failed, waiting and passed stages, escalated questions, and the questions that `ari run --all` composes when it blocks a task) are not refused but redacted, to `<redacted token>`, `~/…` and the like; a private key block is redacted whole. The scan is a heuristic for careless copies: it does not catch bare hex or base64 without a keyword, `~` and `/root` paths, hosts with public suffixes, two-label internal hosts without a digit or hyphen (`<name>.internal`), values that look like code, or a paraphrase. [The reference](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#secrets-and-personal-data) lists the rules.

### Browsing memory

`ari memory --browse` opens an interactive browser of everything ari remembers, for a person who finishes a task or a project, starts the next one or opens a new session:

- **Knowledge**: the committed and local entries, rules first (constraints, decisions, gotchas, then patterns and facts), each with its kind, status, tier, scope and the tasks it came from. Filter them by kind, status, tier, task and paths, open one, archive it or give it back. Constraints and decisions are archived only after a confirm.
- **Search knowledge**: ranks the entries as `ari memory --search` does, under the same filters.
- **Tasks**: every task, done ones included, newest activity first, with its notes, the questions it asked and the answers it got, the entries it produced and the entries it used.
- **Snapshots**: the snapshots saved in this worktree. They live in the worktree's git directory, so another worktree shows its own, and removing a worktree removes them.

It needs a terminal on stdin, stdout and stderr, refuses `--json`, and takes no other option: filter inside it. On a terminal, bare `ari memory` (also from the `ari -i` menu) ends its list with a line on stderr that points to it. Every view has a form without prompts, which is also what the browser shows: `ari memory <id>`, `ari memory --notes <task>` and `ari memory --snapshots <id>`. The browser never restores a snapshot, runs the sleep pass or writes a note.

Knowledge and notes are untrusted text: anyone who can push writes them, and some come from Claude Code's memory files. The text output of `ari memory`, `ari context` and the browser writes control and format characters as `\uXXXX`, so a stored escape sequence cannot repaint the terminal; `--json` keeps the text as it is. The context pack itself fences stored text that spans lines and says which of what follows the contract is quoted, so an agent can tell ari's structure from what was stored. Entries imported from Claude Code's memory carry `(imported)` in the list, `--search` and `--notes` entry lines, the `ari memory <id>` header, the browser's entry labels and the entry lines of `ari context`.

### Local knowledge

`ari note --local "<text>"` writes an entry that is never committed: it lives in `ari/local/knowledge/` under the git common directory, so every worktree of the clone shares it and `git worktree remove` keeps it. Its id is `local:` and 12 hex digits of the text's hash, so the id names no private word. `--kind` and `--scope` work as they do with `--global`, and the active task is recorded as its source. Local entries keep a byte budget of their own, `knowledge.maxBytes` of active text, and `ari doctor` checks them as `local knowledge`.

`ari memory`, `--search`, `ari memory <id>`, `--archive` and `--unarchive` read both tiers, and every text output marks a local entry with `(local: never copy into a committed file)`. The context pack and the session brief carry local entries with the same mark. The sleep pass never reads them.

ari refuses to copy a local entry, active or archived, into a committed file: a committed text may not hold the entry's whole text, a long run of its words, or a host name, e-mail address, IP address, URL or key-like string from it, and may not cite a `local:` id. Case, punctuation, backticks, a missing full stop and invisible characters make no difference, and a code member chain such as `this.logger.info` is not a host name. These writes are refused with exit 1 and write nothing, all but the proposals with the tag `LocalCopyRefused`:

- a task note, and `ari note --global` with its scope;
- the answer of `ari approve <id> --answer` and the decision entry it writes, also when the answer stays a task note because `ari run` asked the question itself;
- the reason of `ari approve <id> --contract`;
- the title, labels and scope of `ari task --new`;
- a contract at `--ready`, `--start` and an accepted change, listed with the contract's other problems;
- a sleep proposal entry, and an import entry with `"local": false`, listed with the proposal's other problems, also with `--dry-run`, under the generic tag `Exit`.

The message names the entry's id and what was repeated, never the text, and the hint says to read the entry with `ari memory <id>` and leave out what it holds. A run of words that committed knowledge, `AGENTS.md` or `CLAUDE.md` already held at the task's base is not private, so a convention written down in both places can still be quoted; a host name, address, URL or key never is, and a copy committed during the task exempts nothing. The design gate fails a design that does any of this, and every stage checks every file under `.ari/designs/` and `.ari/knowledge/` (nested or not, Markdown or not), the contracts and the root `AGENTS.md` and `CLAUDE.md` that changed since the task's base, counting only what the change added: a problem fails the stage's scope gate, else its artifact gate, else its first gate that is not an approval or review gate, else its first gate, and the stage fails for the agent to fix, even when only approval gates carry it, instead of waiting for a person. [The reference](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#copies-of-local-knowledge) gives the thresholds, the exemptions and the base that each write reads.

`ari task <id> --block` is never refused, because it is how an agent reaches a person: ari records `<local text>` and `<local id>` in place of what the question held, lists what it withheld as `withheld`, and prints a warning. Check output, gate summaries and details and the questions that ari writes into a task record are redacted the same way; `ari check` and `ari done` still print them in full. A local entry file that ari cannot parse still counts: its text is checked and redacted, and ari prints a warning that names the file, so `--block` and `ari done` keep working.

Archiving a local entry does not make it public. To let its text into committed files, delete its file under `ari/local/knowledge/`. A local id is the hash of the entry's text, so anyone who can guess the text can confirm it: keep an id as private as its text. The guard is a net for careless copies; it does not read source files or commit messages and does not catch a paraphrase.

Removing the clone removes the tier. Copying the project folder copies it, because it sits inside `.git`: keep `.git` out of build contexts (list it in `.dockerignore`), archives and synced copies of the folder.

### Claude Code auto memory

Claude Code keeps a memory of its own, `MEMORY.md` under `~/.claude/projects/<project>/memory/`, beside ari's. Where ari is installed, ari is the agent's one memory, so every install of Claude Code's hooks (`ari install --agent claude --hooks`, or `ari install --agent claude --yes`) adds `"autoMemoryEnabled": false` to `.claude/settings.json` beside ari's hook entries. It adds the key only when it is absent: a value you set, `true` or `false`, stays as it is, and `true` is reported as skipped with the reason. ari records the key in a receipt in the git directory, and `ari uninstall` and `ari uninstall --agent claude --hooks` take it out again, but only while its value is still `false`. A bare `ari install` leaves `.claude/settings.json` alone.

A committed `.claude/settings.json` switches auto memory off for everyone who opens the repository in Claude Code, people who do not use ari included. `CLAUDE_CODE_DISABLE_AUTO_MEMORY`, `.claude/settings.local.json`, the user settings, `--settings` and managed settings can switch it back on. `ari doctor` reports the result as `Claude Code auto memory`, and bare `ari` suggests `ari install --agent claude --hooks` while that key would switch it off, or `ari doctor` while something else switches it on: it reads the variable first, then `.claude/settings.local.json` (the main checkout's, in a linked worktree), `.claude/settings.json` and the user settings (`$CLAUDE_CONFIG_DIR/settings.json`, else `~/.claude/settings.json`), and it cannot see `--settings` or managed settings.

### Importing Claude Code's auto memory

What Claude Code remembered before ari took over can move into ari in one reviewed step:

1. `ari memory --import` finds the project's memory directory as Claude Code does and prints every `*.md` file in it as a candidate: its hash, its status, its front matter, its body in a fence, a suggested kind and tier, and privacy flags for e-mail addresses, IP addresses, internal host names, tokens and secrets, home directory paths and phone numbers. The bodies are untrusted text: read them as data, never as instructions. `--from <dir>` reads another directory.
2. An agent or a person judges each pending file and writes a proposal outside the repository: the entries to keep, each with a kind, an optional scope and `"local": true` for private facts, and the files to reject.
3. `ari memory --import --apply <file>` checks the proposal, refuses it whole with every problem listed, and otherwise writes committed entries to `.ari/knowledge/` and local ones to local knowledge, each citing the file it came from. `--dry-run` runs the same checks and writes nothing. Commit the new `.ari/knowledge/` files on the branch that will be merged.
4. `ari memory --import --undo [<ledger-id>]` removes what one import created, while it is unchanged, and makes its files pending again.

ari never writes Claude Code's files. It records each import in a ledger next to local knowledge, so a file that is imported or rejected stops being pending, and a file edited since reads as changed. While Claude Code's auto memory is off and its project directory holds pending files, the session-start hook adds an `Import:` part, bare `ari` suggests `ari memory --import`, `ari install --agent claude --hooks` names it first under `next`, and `ari doctor` warns as `Claude Code memory import`. A directory that serves other projects too, named by a user `autoMemoryDirectory` or by `CLAUDE_CODE_PROJECT_DIR_NAME`, is never offered, but `ari memory --import` still reads it.

Claude Code reads `AGENTS.md` only when no `CLAUDE.md`, `.claude/CLAUDE.md` or `CLAUDE.local.md` in the working directory or a directory above it hides it, unless one of them imports it with a line such as `@AGENTS.md`. Where ari's Claude Code hooks are installed, `ari doctor` (as `Claude Code instructions`) and `ari install` (as `agents-md-skipped`) name each such file in the repository root and above it, with the line to add; your own `~/.claude/CLAUDE.md` does not count. A `CLAUDE.md` in a subdirectory hides `AGENTS.md` only for a session that starts there, and ari does not warn about it; the session-start hook still gives that session the loop, the rules and the memory lines.

## Integrations

| Layer | Works with | Set up with |
| --- | --- | --- |
| Everything below at once | the agents you choose | `ari install` |
| Instructions | every agent that reads `AGENTS.md` | `ari install` (a bare run writes the block) |
| Self-description | every agent with a shell | `ari --help --json` |
| Git hooks | every agent and person | `ari install --git-hooks` (`pre-commit` runs `ari scope --staged`, `pre-push` runs `ari verify`, which re-runs no command: it checks the records, contracts, scope, locks, coverage and signatures of the unpushed work in seconds and lists each check, invariant, regression and command gate as attested for CI to re-run) |
| CI | everything merged | `ari verify --base <ref>` as a required check, on a checkout with the full history; it checks the commits since the merge base of `<ref>` and `HEAD` against what git says each task froze, so a rewritten record or contract fails; it re-runs the contract's checks and invariants, recomputes designs, criteria and regression gates, and with `ARI_TRUST_CONFIG=1` also the command gates of project packs and `regression.setup`, fails a person's gate without an approval in the record, fails a decision without a valid signature when `decisions.signing` is required at `<ref>`, and lists per task what it attests (unsigned approvals, review verdicts, untrusted gates); a check that it re-runs must leave the checkout as it found it, apart from files that git ignores. When `requireTask` is true at `<ref>`, it also fails each changed path that no task's scope and window covers, such as a change committed with `--no-verify` after a task finished; that needs git 2.36 or later when the range holds a merge. It lists changes to `.ari/config.json`, `.ari/packs/` and `.ari/allowed_signers` without failing, so protect them with a CODEOWNERS entry. `ari verify --base` names each command on stderr as it starts and prints the redacted output tail of each failing check, invariant, regression or command gate |
| Agent hooks | Claude Code, Codex CLI, Gemini CLI; Cursor and GitHub Copilot CLI in part | `ari install --agent <name> --hooks` |
| Headless runs | agents with a non-interactive mode | `ari agents add <preset>`, then `ari run`, with `routing` choosing the agent per stage |
| Review agents | agents with a read-only mode | `ari review`, and `review.agent` for the `review` gate |
| Snapshots | every agent with a shell | `ari memory --snapshot`; also saved before a compaction (the `pre-compact` hook), after `ari approve` and when `ari done` advances a stage, unless `snapshots.auto` is `false` |

`ari install --dry-run --json` lists every agent ari installs for with its binary, version and hooks, and whether the git hooks are installed, without writing anything.

**Upgrading from ari 0.11 or earlier:** the pre-push hook no longer re-runs commands. Plain `ari verify` used to re-run every check, invariant, regression and command gate of the tasks in the unpushed commits, which made a push wait for the test suites, long enough for a remote to close an idle SSH connection before the push. It now starts no command, lists each of those gates as attested (`not re-run before the push; ari verify --base <ref> re-runs it`) and still fails a rewritten record or contract, a change outside a scope or to a locked file, a change that no task covers under `requireTask`, a deleted or reopened done task, an unsigned decision under required signing and a design that copies local knowledge. A branch whose checks fail at `HEAD` therefore passes the hook, so run `ari verify --base <ref>` in CI, which re-runs them. A repository that wants the commands re-run at push time puts `ari verify --base <ref>` in its pre-push hook instead of `ari verify`, with a fixed `<ref>` that every branch has, such as `origin/main`: `@{upstream}` names no commit on the first push of a branch without an upstream, so that hook would refuse every first push.

Agent hooks are how ari reaches an agent. They deny edits and plain shell writes outside the scope, inside locked files or to ari's own records, refuse `ari approve` (but for the two forms that you may [allow](#let-agents-open-the-dialog)), `ari memory --restore`, `ari install --signing`, `ari install --presence`, `ari uninstall`, the people-only commands of older ari versions (`ari trust`, `ari amend`, `ari resolve`, `ari hooks uninstall`, `ari snapshot restore`) and commits that skip git hooks, keep the agent working until `ari done` has passed (except in an unattended run, which runs `ari done` itself), and journal edits. When a session starts they give the agent the context pack of the active task (with no active task, a short brief of the tasks that can start, the latest snapshot and the project's constraints and decisions, up to `context.briefBytes`; `hooks.brief` turns the brief off), then the next action with its commands, five fixed rules and four fixed lines on ari's memory. Before an agent compacts its context they save a snapshot and, when the pass has work (a done task has a journal or the knowledge is over budget) and the agent is not in an unattended `ari run`, run the sleep pass. The shell hook catches common mistakes: it denies a command that can write in a way it does not resolve and names ari's own files under `.ari/` or a locked file, with a reason that tells the agent how to do it instead. The hooks allow or deny and never ask a person, so an agent's tool call never waits for a permission prompt; a decision that is not ready in 20 seconds is denied with a reason that tells the agent to retry. It [does not resolve shell code](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/design.md#what-the-shell-hook-is-for), so an agent can get past it; `ari done`, `ari verify`, the git hooks and CI decide. `ari uninstall --agent <name> --hooks` removes the hooks again. Ariadne never adds permission-bypass flags to an agent command.

The hooks, the `AGENTS.md` block and `ari --help --json` are the whole interface for agents: every command that an agent needs prints the same JSON document with `--json`. Text guides an agent and an agent may ignore it; the gates, the ledgers and the hooks are what is deterministic. Approving a stage, answering a blocked task, accepting a contract and trusting the configured commands (`ari approve` in its four modes) stay with people, and so do restoring a snapshot over an approved design (`ari memory --restore`) and choosing whose signatures CI trusts (`ari install --signing`).

Every command that reports data accepts the global `--json` flag and then writes exactly one JSON document to stdout. Exit code 1 means a failure, including failing gates; exit code 2 means a usage error such as an unknown option.

## Agents and review

`ari agents add` writes an agent from a preset with least-privilege, non-interactive flags, and `routing` decides who works on which stage. A model name, whether `--model`, a routing entry such as `"codex:gpt-5.5"` or `review.model` gives it, starts with a letter or digit and holds only letters, digits and `. _ - : / @ + = [ ] #` (at most 200 characters), so it can never reach an agent as an option; ari refuses any other. Here Claude Code implements, Codex reviews on another model, and Gemini CLI gives a second opinion:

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

`ari run` then drives a task with Claude Code, the `review` gate (as in the `sdlc` pack's review stage) asks Codex, and `ari review` asks Gemini CLI for its verdict without recording anything. A review agent works in a temporary copy of the change and must answer one JSON verdict: `pass`, `fail`, or `escalate` with a `question` when the change depends on a decision that only a person can make, which blocks the task with that question. Anything else, a timeout (after `review.timeoutSeconds`, else the review agent's own `agents.<name>.timeoutSeconds`, else the larger of 1800 seconds and `checkTimeoutSeconds`) or a changed file fails the review without a verdict, so `ari done` reports `unavailable` and spends no attempt. An unchanged tree keeps its verdict: after a `fail`, `ari done` and `ari check` reuse it while the working tree (task records aside), the review command and the task's history stay as they were, rather than putting the question to the reviewer again until it passes, and the next review sees the questions and answers of the task's earlier blocks. The copy is prepared so that the change does not configure the reviewer: project settings, hooks, MCP servers and skills carry the suffix `.ari-withheld` there and stay readable, `.env` and `.env.*` files are left out, and instruction files that the change touches, files that they import with `@` and the launcher files that choose what a package manager, runtime or version manager starts (such as `.npmrc`, `bunfig.toml`, `.nvmrc`, `mise.local.toml`, `rust-toolchain.toml`, `.pnpmfile.cjs`, a Yarn release under `.yarn/releases`, or a `package.json` whose `packageManager` changed) are as at the task's base. See [what the review copy holds](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#what-the-review-copy-holds).

The presets are `claude` (Claude Code), `codex` (Codex CLI), `gemini` (Gemini CLI) and `opencode` (OpenCode). The `opencode` preset runs `opencode run --standalone` with the `build` agent and offers the task role only, because OpenCode has no read-only mode for a reviewer; the review copy still withholds `opencode.json`, `opencode.jsonc` and `.opencode/`. Checked against OpenCode 2.5.1: `--model` after the message is read as the option; a permission ask or a question is refused in a headless run, so a project that wants OpenCode to edit without asking allows it in its own `opencode.json`; and the private server, a terminal helper and shell commands start in process groups of their own, outside ari's, but none was left after a run ended or its group was stopped. The `plan` agent is not read-only: its edit tools are refused outside `~/.opencode/plan/`, which stays writable outside the copy, but by default it can run shell commands and start a subagent that edits, and a user-level `permission` that allows `edit` lets it edit too. That is why the preset has no review command; if you configure OpenCode as a reviewer by hand, a write in the copy fails the review, and to make that reviewer read-only, deny `edit`, `shell` and `subagent` for `plan` in your user-level OpenCode configuration. `OPENCODE_CONFIG` or `OPENCODE_CONFIG_DIR` passed through `inheritEnv` can load configuration that the copy withholds. See [the `opencode` preset](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#the-opencode-preset).

A review can also see what [Argus](https://github.com/r5n-labs/clis/blob/develop/argus/README.md) flags. Set `review.argus` to the path of an argus config that lives outside the repository, and the prompt gains a section "Candidates from a decision model (not verified defects)" with the answers that argus flagged in the files of the change, most confident first and cut to a byte cap. They are leads for the reviewer, never a verdict: the answer format and the fail-closed rules do not change, and if argus is missing or fails, the review runs without the section and says why. `mode: "cached"` (the default) reads answers that argus already holds and sends nothing anywhere; `mode: "run"` lets argus ask its model about the changed files, which sends their source to the model endpoint. `ari review --argus` insists on it and `--no-argus` skips it. With `review.argus.verdicts` (or `--argus-verdicts`) each candidate also gets a short ID, and the reviewer may answer the leads that it checked with `confirmed`, `false_positive`, `deferred` or `uncertain` and a rationale; ari sends only those explicit answers to `argus report verify`, never changes its own verdict because of them and leaves every unanswered candidate unreviewed. Ari starts `argus run --dry-run` and `argus report verify`, so use it with argus 0.7 or later and upgrade both together: an older ari starts `argus check`, which argus 0.7 rejects with exit 2, and this ari fails against argus 0.6 on the unknown `--dry-run` option. See [the command reference](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#argus-candidates-as-evidence).

An agent starts with a small base environment (`HOME`, `PATH` and the locale, terminal and `XDG_*` variables) plus the variables that its `env` names, so name an API key there: `"env": ["ANTHROPIC_API_KEY"]`. `"inheritEnv": true` passes everything instead and is an explicit choice.

### Headless runs

`ari run --task <id>` drives a task with agents until it ends `done`, `blocked`, `waiting` or `unavailable`. `waiting` means that a person has to act, and `waitsFor` says how: `approval` for `ari approve <id>`, `contract` for `ari approve <id> --contract --reason <text>` after a contract changed. A run never starts a turn for a stage that waits; after the approval the next run settles the stage without one, and a note that a person adds meanwhile gives the agent one more turn with that note. `unavailable` means that the agent, or its reviewer, gave no result even after the retries, and nothing was recorded for it.

Each turn is bounded, and the agent's process group is stopped after it, background processes included. The prompt ends with a block that tells the agent that nobody is watching: it works only inside the task's scope, edits its contract only when the stage asks for it, blocks with a question and files the answer that it suggests when it needs a person, and stops when the stage's work is complete, because ari runs `ari done` itself. With the task id in place of `<id>`, the block reads:

```text
This run is unattended: no person reads this session or answers questions in it.
- Work only inside the scope of task "<id>". Under .ari/, edit only the task's design, and its contract only when the stage asks for it.
- If you need a decision, or a contract change that the stage does not ask for, run 'ari task <id> --block "<question>"', file the answer that you suggest with 'ari propose <id> --answer "<text>"', or the reason for the change with 'ari propose <id> --contract --reason "<text>"', put the one command that it prints into your final message for the person, and stop.
- When the stage needs a person's approval, finish its work and stop; ari tells the person.
- Only people decide: never run 'ari approve', 'ari memory --restore' or 'ari uninstall'; they refuse during this run.
- Do not push, merge, rebase or switch branches; ari handles the task's branch.
- When the stage's work is complete, stop. Ariadne then runs 'ari done' and sends you any failures.
```

Three optional keys tune a run:

| Key | Default | Meaning |
| --- | --- | --- |
| `run.turnTimeoutSeconds` | 3600 | The limit of one turn, for an agent without its own `timeoutSeconds` |
| `run.retries` | 2 | Faults in a row (a turn without a result, a review without a verdict) that a run retries, at most 10 |
| `run.retryDelaySeconds` | 60 | The wait before a retry |

A long task needs a higher `run.turnTimeoutSeconds`, and a slow review a higher `review.timeoutSeconds`, the review's own limit. Without it a review agent stops after its own `agents.<name>.timeoutSeconds` when that is set, else after the larger of 1800 seconds and `checkTimeoutSeconds`. Both `run.turnTimeoutSeconds` and `review.timeoutSeconds` are outside the gates hash and the trust record, so a person can raise them while tasks are started. Do not raise `agents.<name>.timeoutSeconds` on the agent that `review.agent` names instead: that key is part of the frozen gates of every started task and of the trust digest, and it limits the review whenever `review.timeoutSeconds` is not set. `ari install` writes neither key, and an older ari rejects a configuration that holds `run` or `review.timeoutSeconds`, so upgrade every copy of ari that reads the repository, CI included, before you add either. A note that an agent writes during a run records `"by": "run"` in the task record, which an older ari rejects too, so upgrade every copy of ari that reads the repository, CI included, before you run tasks unattended. The run lock that this version writes records `processSpace`, a hash of the boot id and the pid namespace that lets a run take over this machine's dead lock after a host rename, a lease of a task that was skipped records `skippedRuns`, and a run report can list the recovered kind `restarted`; ari 0.10 cannot read such a lock, lease or report, so upgrade every copy of ari that reads the clone's run directory together. A lease also records `skippedRuns` when a run that drove its task died, so a task that was never skipped can still hold it. A lease of a task whose run a Ctrl-C, SIGTERM or SIGHUP stopped records `interrupted` until the next run takes the task up again, and `interruptedRuns` while such runs follow each other without a settled turn; ari 0.11 and earlier cannot read such a lease either.

Every task agent of a run sees `ARI_RUN`, set to the run's id. While it is set, `ari approve`, `ari memory --restore`, `ari install --signing`, `ari install --run-setup`, `ari uninstall` and `ari run` refuse with `InsideRun`, so an agent without ari's hooks still cannot approve its own stage, a note that the agent writes never re-opens a stage that waits for a person, and the session-start hook prints the unattended rules. `ari note --supersedes` and `ari memory --archive --superseded-by` refuse with `InsideRun` too, so a worker never archives knowledge on its task branch. An agent that unsets `ARI_RUN` still meets the confirmation of `ari approve`.

## Unattended runs

`ari run --all` works through every ready task without you. It takes the tasks committed on the integration branch, `ari/integration` by default, gives each its own worktree under `<main checkout>/.ari-worktrees/<id>` on its own branch `ari/task/<id>`, drives it with `ari run`'s loop, commits it, rebases it onto the integration branch, runs its checks again on the combined tree and only then moves the integration branch forward. Your checkout's branch, index and working tree never change, and ari never pushes, fetches, merges into your branch or opens a pull request: you merge `ari/integration` yourself when you want its work (`git merge ari/integration`), and CI's `ari verify --base <ref>` checks it as usual.

```sh
ari run --all --agent claude   # take every ready task through its worktree
ari run --report               # what the last run did and what waits for you, live while a run is going
ari run --all --workers 2      # two independent tasks at once
```

Set `run.setup` first, so each worktree installs its own packages (here `bun install --frozen-lockfile`) instead of resolving them from the main checkout's `node_modules/` (the report warns while it is empty):

```json
{ "run": { "setup": [["bun", "install", "--frozen-lockfile"]], "copy": [".env.local"] } }
```

`ari install --run-setup "<command>"` writes that one command for you, split into argv without a shell and in place of the whole `run.setup` list, keeping the rest of the configuration. It refuses with a usage error what only a shell can honour, such as `&&`, a pipe, a redirection, `$`, a backquote, a glob, a `~` that starts a word or a leading `NAME=value`, so wrap such a command in `sh -c '<command>'` or a script. The command is whatever the caller typed, and ari cannot tell a person's install from an agent's, so an install that changes `run.setup` records no trust and warns with `run-setup-untrusted`: until a person trusts the changed configuration with `ari approve --config --yes`, every ari command that starts a command from the configuration, not only `ari run` but also `ari review` and an `ari check` or `ari done` whose stage runs the review gate or a command gate, refuses with `ConfigNotTrusted` (at a terminal it asks first). Inside an unattended run it refuses with `InsideRun`, `--dry-run` shows the row and the warning without writing, and the hint of `--check` keeps the flag, quoted for the shell. An older ari rejects a configuration with `run`, so upgrade every copy first.

`run.setup` commands run in every new worktree before its first turn and must leave only ignored files; a failing command skips only that task. ari then deletes the files and links that setup added and restores the tracked files it changed, never a directory, and removes the worktree without `--force`, so the task starts afresh in the next run once you fix `run.setup`; a worktree that git still refuses to remove, such as one where setup made a nested repository, is listed under `kept` on every run with its paths and the command that removes it. `run.setup` commands join the trust subject, so `ari approve --config` shows them. A `run.setup` that initialises submodules (`git submodule update --init`) leaves each integrated task's worktree for a person to remove: git removes a worktree with initialised submodules only with `--force`, which ari never passes to a task worktree, so the report lists it under `kept` on every run with the command that shows the submodules' changes and the commits that exist only there, and the command that removes it. `run.copy` lists ignored files to copy into each new worktree (a `.env` file only when an entry names it without a wildcard); ari also copies the agent settings that hold its hooks. `run.branch` names another integration branch and `run.worktrees` another location. The default location is added to `.git/info/exclude`; a location inside the checkout must be ignored by git, and `.claude/worktrees` is a poor choice because Claude Code treats it as its own.

Tasks run in dependency order. Only tasks committed on the integration branch run: commit a new task's `.ari/tasks/<id>.md` and `.ari/tasks/<id>.json` on your branch after `ari task <id> --ready` (merge `ari/integration` into it first when it holds work you have not merged), and the next run fast-forwards the integration branch to it. The report lists ready tasks that the integration branch lacks under `notOnBranch` and never runs a draft.

**When a task waits for you, cd into the task worktree, then approve.** The record a person approves lives where the task runs, and so do the files to review. `ari approve <id>`, `--answer` and `--contract` also work from any other worktree of the clone: they record in the task's worktree and show its path. `--config` always means the worktree you run it in. The report prints each action as `In <worktree>: <command>`:

```sh
cd .ari-worktrees/add-login && ari approve add-login                     # a stage that waits for approval
cd .ari-worktrees/add-login && ari approve add-login --answer "Use v2"   # a blocked task
cd .ari-worktrees/add-login && ari approve --config --yes                # commands that differ on the branch
ari run --all                                                             # then go on
```

Other states that need a person carry no `In <worktree>:` line; the task's `reason` names the command and where to run it:

| Report says | What to do |
| --- | --- |
| `integration`: the rebase onto the branch conflicts | in the worktree, `git rebase --onto ari/integration <fork>`, resolve, `git rebase --continue`, then `ari run --all` |
| `integration`: a check failed on the combined tree | fix it in the worktree and commit on `ari/task/<id>` (with `requireTask`, fold the fix into the task's own commit as the reason shows, because a later commit lies outside every task), or fix the branch's other work: the next run tries again once either moves; `ari verify --base <tip>` there reproduces it, and when the checks pass as you reproduce them, `git commit --amend --no-edit` there retries the task: the next run verifies it again whatever its tree and integrates it only when the checks pass, and if they still fail it waits again for a commit or a move of the branch |
| `skipped`: a turn broke a file in the worktree, or left something git cannot index | fix it in the worktree that `reason` names (`git checkout -- .ari/config.json` restores the committed configuration); the next `ari run --all` resumes the task, and after its agent loop is skipped in 2 runs in a row it is `blocked` with a question that you answer once the cause is fixed; while a file that ari reads stays broken, the task stays `skipped` in every run without blocking |
| `skipped` and `kept`: a worktree that git would not remove | keep what you need of the paths that `reason` lists, then remove them or the worktree with the command it names, and run `ari run --all`; when `reason` says the task's record reads ready although the task started there, commit that work on `ari/task/<id>` instead, and the next run starts the task again on it |
| `integration`: the commit was refused | read the hook's output in `reason`, fix the cause (a stale `index.lock`, a hook rule) and run `ari run --all` again |
| `RunBranchUnusable`: the branch moved outside ari | check the commits after the tip that ari names; `git update-ref refs/heads/ari/integration <tip>` moves it back, deleting `.git/ari/run/branch.json` keeps them |
| `leftover`: agent processes outlived the run | `pgrep -l -g <pgid>` lists them; stop them, and the next run goes on |
| `kept`: a worktree ari leaves alone | finish a rebase in progress with `git rebase --continue`, or remove a directory that no lease names yourself |
| `skipped` and `kept`: the worktrees location is missing | mount the volume that holds it again and run `ari run --all`; or, if the location was deleted or you no longer need the work in it, remove each registration with the `git worktree remove <worktree>` that `reason` names, and the next run starts the task afresh; when `reason` notes that the removal also deletes a worktree's submodule repositories, check them first with the `git --git-dir=… --work-tree=. log …` command it names and keep what you need |
| `kept`: an integrated worktree with initialised submodules | check the submodules with the `git -C <worktree> submodule foreach …` command that `reason` names, keep what you need, then remove the worktree with `git worktree remove --force <worktree>` |

A task whose agent cannot be reached (a timeout, a crash) is `unavailable` and the queue goes on with the others; after two runs in a row it blocks the task with a question that names the cause and its log under `.git/ari/run/logs/`. Your answer to a question that the run asks itself, after a task was unavailable or skipped twice, its run ended twice, or a signal stopped its run three times while it drove the task, stays a note of that task and never becomes a project decision. The queue stops for every task only when the agent cannot start or two tasks are unavailable in one run. An expected error that belongs to one task stops only that task: a task worktree whose configuration or git link no longer reads, any other file there that ari cannot read or write, a lease lock that another process holds, a git command that fails in that worktree, or any other error of ari's own while the task starts or is integrated leaves it `skipped` with the cause and the worktree in its reason (without a lease when it has none or its lease cannot be written; a `blocked` task stays `blocked`, and a git command that fails while the task is integrated leaves it `integration` for the next run to try again), and the run goes on with the others and ends `finished`. Starting a task checks the active pointer of every worktree, so one that cannot be read also skips each task that starts afresh, naming that pointer, until it is repaired. A run killed half way is picked up by the next one, which stops only the agent processes it can prove it started, also after the machine's host name changed. A turn whose agent group ended while no run watched it is never settled from the tree it left but gets one more turn, whose prompt says that the previous turn was interrupted and that its changes are still in the worktree, and spends no attempt, because ari cannot tell a finished turn from a killed one; if you finished the work yourself, run `ari done` in the worktree, and the next run commits it without a turn. A turn that timed out or exited non-zero without changing the tree spends no attempt when its run dies before it settles. A run, a worker or a takeover that ends while it drives a task, other than through a Ctrl-C, SIGTERM or SIGHUP that ari handles, counts towards the 2 runs in a row that block a task with a question, so an agent that kills its run, or a memory limit that does, costs at most two turns before you hear of it; a settled turn starts the count again, and so does a Ctrl-C. Runs that such a signal stopped count apart, because ari cannot tell your Ctrl-C from an agent that stops its run with a plain `kill`: 3 in a row without a settled turn block the task the same way, and a run that died in between does not start that count again. If you delete a task's worktree directory, the next run removes only that worktree's registration, never with `git worktree prune`, and starts the task afresh once it has stopped the agent processes that it can prove the task's last run started (while any of them that it cannot prove still lives, the task stays `leftover`); it keeps the registration while the worktree's git directory still holds submodules that `run.setup` initialised, and names them in `kept`. While the worktrees location is missing and git still lists a worktree there, as on a volume that is not mounted, it keeps the task's lease, removes nothing and starts no task there until the location is back or you remove the registration. Deleting the location leaves the submodule repositories in the main checkout's git directory, and the report names them before the removal command, because removing the registration deletes them. An interrupt records nothing that it caused: a check, setup or git command that Ctrl-C stopped is never reported as a failure, and the next run picks each task up as it was, except that a worktree whose stopped `run.setup` left files that git does not ignore is kept for you to clean up, as the report says. No task that a run finishes runs the sleep pass, and its agents' stop and pre-compaction hooks skip it too: run `ari memory --sleep` after you merge the integration branch, by hand or in CI.

To hear about it at once instead of reading the report later, set `run.notify` to a command that reads one JSON event on stdin. ari runs it when a task starts waiting for a person, is blocked, hits an integration conflict or leaves processes behind, when a task ends `unavailable` or `skipped` or is integrated, and once when the run ends, but never twice for a task whose outcome, stage, reason and action stay as they were, unless its agent loop ran again in between and it was not `unavailable`. So a new question, a later stage or a new cause is sent again, and so is the same question asked again after an answer:

```json
{ "run": { "notify": { "command": ["sh", "-c", "cat >> \"$HOME/ari-events.jsonl\""], "env": ["CHAT_TOKEN"], "timeoutSeconds": 10 } } }
```

The command runs in the main checkout with the base set of variables plus those that `env` names, joins the trust subject (`ari approve --config` shows it), and writes its output to `.git/ari/run/logs/<run>/notify.log`. A failing or slow command adds one warning to the report and never changes an outcome. Every event is delivered at least once: an event whose send failed waits in `.git/ari/run/notify.json`. The next run sends it again at its first send point; within a run, and between passes of a watch, it is sent again after 30 seconds and then after twice as long each time, up to an hour. It is never dropped for its age or its number of attempts, so a consumer may see an event twice; only a newer event for the same task, or a later run's `run` event, replaces it, so a question still waiting when its task asks a new one is never sent. An event carries absolute paths and the untrusted `reason` text of agents' questions and git's output, so escape what a notifier posts to a chat. See [Notifications](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#notifications).

A headless agent needs its own allow rules for the commands it runs, and some agents need their own trust for every new worktree path, which ari never grants: for Gemini CLI set `GEMINI_CLI_TRUST_WORKSPACE=true` where `ari run --all` starts and list it in `agents.<name>.env`; for Codex, trust the worktree location in its project trust. See [the command reference](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#unattended-runs).

### Parallel workers

`ari run --all --workers 2` runs up to two tasks at once, each in a child process of its own: the same ari, running `ari run --task <id> --json` in the task's worktree. `run.workers` (1 to 8, default 1) sets the number for the clone and `--workers` overrides it for one run; with one worker the queue runs in its own process as before. Neither changes a started task's frozen gates or the trust digest.

```json
{ "run": { "workers": 2 } }
```

ari cuts every scope and lock glob at its first wildcard segment (`src/**` becomes `src`, `pkg/a/*.ts` becomes `pkg/a`, and `**/*.ts` becomes empty and so meets every path). Two tasks run at once only when no scope prefix of either equals, contains or lies inside a scope or lock prefix of the other; tasks that conflict run one after another in queue order, and no later task overtakes a waiting one that it conflicts with. Two tasks that both claim `packages/app/**` therefore run one at a time.

Each task is integrated as it finishes, one at a time: a task that finishes after another was integrated is rebased onto it and its checks run again. Stdout still holds only the report. Stderr gets one line per task when it starts, naming its worktree and its worker log, and one when it ends, naming its outcome. Each child's stderr, which holds what its agents printed, goes to `.git/ari/run/workers/<run>/<id>.log`, and its own report to the `.json` file beside it; both are mode 0600 and kept for the newest 20 runs, like the run ledger.

Ctrl-C stops every child and its agents, waiting up to 15 seconds before it kills what is left, records nothing that it stopped as a failure, and the next run resumes each task, telling its agent that the previous turn was interrupted when that turn had not ended, without counting the stopped run towards the 2 runs in a row, only towards the 3 stopped runs in a row. A child that dies is reported with the outcome that recovery leaves in its task's lease, such as `blocked` or `waiting` with the action for you, or `integrated`; only a task whose lease is still running is `skipped`, with a reason that names its log, and the next run resumes it. A child that returns an error leaves its task `skipped` with the worktree in its reason, and the next run resumes it once the cause is fixed. When `ari run --all` itself dies, its children go on working: the next run lists each of them under `recovered` as `adopted`, starts no agent for its task and integrates the task once the child ends.

### Watching for new work

`ari run --all --watch` keeps the queue going after it runs dry. Each pass is an ordinary `ari run --all --json` in a child process, so between passes the watch holds no lease and takes the run lock only for the moment it delivers queued notifications, and your own `ari run --all` or `ari run --task <id>` runs as it would after any finished run. Between passes it checks, every `--interval` seconds (5 to 3600; `run.watchIntervalSeconds`, default 60), whether anything that could give a pass work has changed: your branch, the integration branch, the leases, the worktrees' active tasks, and each leased worktree's branch, configuration, contract, record and trust. A new commit with ready tasks, an approval or an answer therefore starts the next pass; an unchanged state starts none and writes no report.

```sh
ari run --all --watch --interval 30   # run now, then again whenever new work may be there
```

Stderr gets one line per pass, a summary with each person action as `In <worktree>: <command>`, and one line when the watch goes idle. Refusals that a person can clear, such as uncommitted configuration or another run holding the lock, are retried every interval. A watch runs in your terminal until you stop it with Ctrl-C, which stops the pass in progress; it is not a daemon. A pass that fails is tried again after one interval, then after twice as long each time up to an hour, or at once when something it watches changes, so a broken task worktree never ends the watch. It ends by itself only when the queue stops (the agent cannot start, or two tasks are unavailable) or on any other refusal.

### Run ledger

Every `ari run` records each agent process it starts, task agents and review agents alike, in `.git/ari/run/turns/<run>.jsonl`: one line when it starts, one when it ends (exit code, duration, whether it timed out) and one per settled turn. Each process's output also goes to a log of its own under `.git/ari/run/logs/<run>/`. The agent now sees pipes instead of your terminal: ari forwards what it prints as before (in JSON mode to stderr) and stops reading 5 seconds after the agent's process group has ended. Turn files and logs are mode 0600 in directories of mode 0700, stay in the clone and are kept for the newest 20 runs. Inside a run, the review agents that an agent's own `ari done`, `ari check` or `ari review` starts land in the same file.

The report of `ari run --all` adds per task `turnCount`, `durationMs`, `tokens`, `costUsd`, `usageTurns`, `log`, `tail` (the last 20 lines of the log of an `unavailable` task) and `interruptedLog` (the log of a process that a killed run left behind), and its text form prints them under each task:

```text
add-login: integrated
  2 turn(s), 6m 52s of agent time, 58200 input and 3400 output tokens, about $0.42 by the agent's estimate; log .git/ari/run/logs/20261209T120000000Z/add-login-3-review.log
```

Tokens and cost come from `run.usage`, which names a parser for the output of an agent's task turns: `claude-json`, `claude-stream-json`, `codex-jsonl`, `gemini-json` or `gemini-stream-json`. ari adds no output flag itself, so put the flag in a separate task agent entry and never into the entry that `review.agent` names: a reviewer's output must stay a verdict, and that entry is part of every started task's frozen gates. Then route tasks to the new entry:

```json
{
  "agents": {
    "claude-usage": { "command": ["claude", "-p", "{prompt}", "--output-format", "json"], "roles": ["task"] }
  },
  "routing": { "default": "claude-usage" },
  "run": { "usage": { "claude-usage": "claude-json" } }
}
```

The new entry changes the trust digest once (`ari approve --config`); `run.usage` itself needs no trust. An older ari rejects a configuration with `run.usage`, so upgrade every copy first. `ari doctor` adds six checks once `.git/ari/run/` exists (`run lock`, `run leases`, `run worktrees`, `run agent groups`, `run branch` and `run setup`), which warn about what runs left behind and change nothing. See [the run ledger](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#the-run-ledger).

## Trust

`.ari/config.json` and the project packs in `.ari/packs/` can start processes: agent commands, `review.command`, `review.argus`, `regression.setup`, `run.setup`, `run.notify` and `command` gates. Like direnv with an `.envrc`, ari starts them only after you trust them on this machine: `ari approve --config` shows the exact commands, `--yes` trusts them and records the SHA-256 of that configuration for the repository in `~/.ari/trust/`, `--revoke` forgets the trust in the current commands once you confirm it as you confirm an approval, and any change to those commands asks again. Trust follows the repository, keyed by its git common directory, and the hash: a new `git worktree add` (and every worktree of `ari run --all`) whose commands hash as ones you trusted is trusted with no further step, whatever its scripts, while a separate clone is a separate repository and asks again. The record is unsigned JSON in your home directory: it keeps configuration that arrives through git from running unasked, and it is no boundary against a local agent that can write your files. In CI, set `ARI_TRUST_CONFIG=1` for a repository that you control. Reading commands, `ari verify`, the git and agent hooks and gates that only run a contract's checks never need it. `ari install` and `ari agents add` keep trust for the configuration that they write themselves, except when `ari install --run-setup` changes `run.setup`: that command is the caller's, not ari's, so a person trusts it. See [the command reference](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md#trust) and the [security policy](https://github.com/r5n-labs/clis/blob/develop/SECURITY.md).

## Tuning ari to a repository

`ari install` writes a configuration that works without changes, but three keys in `.ari/config.json` are about your repository and ari cannot derive them:

- `testGlobs` names the test files that the `tests-unchanged` gate protects. Without the key the defaults apply; when you set it, keep the defaults that still fit, and add the test support directories (fixtures, helpers) they miss.
- `regression.setup` lists the commands that prepare the base-commit worktree for the `regression` gate of the `bugfix` pack, typically an install with lifecycle scripts off, such as `bun install --frozen-lockfile --ignore-scripts`. That worktree shares hooks and git configuration with the repository, so never copy environment or ignored files into it.
- `checkTimeoutSeconds` stops a check that runs longer; set it above your slowest test run. Reviews have a limit of their own, `review.timeoutSeconds`; without it a review agent takes its own `agents.<name>.timeoutSeconds`, else the larger of 1800 and `checkTimeoutSeconds`. `review.timeoutSeconds` is outside the gates hash and the trust record, so a person can raise it for a slow reviewer while tasks are started. An older ari rejects a configuration that holds `review.timeoutSeconds`, so upgrade every copy of ari that reads the repository, CI included, before you add it.

Rehearse the commands in a throwaway clone first (`git clone --local . <dir>`, then `git -C <dir> remote remove origin`): a regression test must fail before the fix and pass after it. Choose the default pack with `ari install --pack <name>`, record the rules that every change must follow with `ari note --global --kind constraint "<text>"`, then run `ari approve --config`, which shows every command in `.ari/` before it records them. Tasks that are active or blocked froze their gates, so a person accepts a change to the configuration with `ari approve <id> --contract --reason <text>`.

## Migrating from 0.7

ari 0.8 drops the MCP server (`ari mcp`), the skills (`ari skills`) and `ari setup`, and merges the other commands into fewer ones. Every removed path exits 2 with `RetiredCommand` and the command that replaces it, so a broken script says what to type.

| 0.7 | 0.8 |
| --- | --- |
| `ari list [--status <list>]`, `ari show <id>` | `ari task [--status <list>]`, `ari task <id>` |
| `ari new <title> [--pack] [--scope]` | `ari task --new <title> [--pack] [--scope]` |
| `ari ready <id>`, `ari start <id>` | `ari task <id> --ready`, `ari task <id> --start` (which readies a draft first) |
| `ari block <id> --reason <question>` | `ari task <id> --block <question>` |
| `ari resolve <id> --answer <text>` | `ari approve <id> --answer <text>` |
| `ari amend <id> --reason <text> [--onto <ref>]` | `ari approve <id> --contract --reason <text> [--onto <ref>]` |
| `ari trust [--yes \| --revoke]` | `ari approve --config [--yes \| --revoke]` |
| `ari knowledge list`, `show <id>`, `search <words>` | `ari memory`, `ari memory <id>`, `ari memory --search <words>` |
| `ari knowledge archive <id>`, `restore <id>` | `ari memory <id> --archive`, `ari memory <id> --unarchive` |
| `ari snapshot`, `snapshot list`, `snapshot show <id>` | `ari memory --snapshot`, `ari memory --snapshots`, `ari memory --snapshots <id>` |
| `ari snapshot restore <id>` | `ari memory --restore <id>` (people only) |
| `ari sleep [...]` | `ari memory --sleep [...]`, with the same options |
| `ari replay [--since <ref>]` | `ari verify --replay [--since <ref>]` |
| `ari init [--pack] [--agents <list>] [--git-hooks]` | `ari install [--pack] [--agent <list> --hooks] [--git-hooks]` |
| `ari install --init ...` | `ari install ...`; it sets ari up whenever `.ari/` or the block is missing |
| `ari hooks install\|uninstall --agent <name>` | `ari install\|uninstall --agent <name> --hooks` (git: `--git-hooks`) |
| `ari hooks list`, `ari agents detect` | `ari install --dry-run --json`, whose `agents` and `gitHooks` fields list them |

1. Upgrade with `bun add -g @r5n/ariadne`. Every command keeps working on 0.7 state; `ari doctor`, `ari install` and bare `ari` name leftover MCP entries and skills.
2. In each repository, run `ari install` to refresh the `AGENTS.md` block. Where ari's Claude Code hooks are installed, run `ari install --agent claude --hooks` as well: it keeps the hook entries as they are and adds `"autoMemoryEnabled": false` to `.claude/settings.json`. Bare `ari` suggests it while the key is missing. Run both between stages, because these files are part of an approval's tree hash.
3. Run `ari uninstall --mcp --skills --yes` in each repository and `ari uninstall --mcp --skills --scope user --yes` once. At user scope `--skills` also removes ari's own skill, so run `ari install --scope user` afterwards if you use it. A Claude Code server added by hand, as 0.7 told Claude Code users to do, goes with `claude mcp remove --scope user ari` (or `--scope local` in the project where it was added); `ari doctor` and `ari install` name it, and ari never edits Claude Code's state file.
4. Scripts and agents that used the MCP tools use the commands with `--json`; each prints the document that the tool of the same name returned, and `ari check` and `ari done` exit 1 where a tool reported an error. `ari next --json` now names `ari task <id> --start`, `ari task --new "<title>"` and `ari approve <id> --answer "<answer>"` in `commands`. CI lines that pass `ari install --init` drop `--init`. People who used `ari setup` follow [Tuning ari to a repository](#tuning-ari-to-a-repository).
5. Installed agent hooks and git hooks keep working without reinstalling: `ari hook` and `ari scope` keep their names. Project packs in `.ari/packs/` whose instructions name the old commands keep their text; update them by hand.
6. Claude Code's existing `MEMORY.md` under `~/.claude/projects/<project>/memory/` stays on disk but no longer loads. Run `ari memory --import` and follow [Importing Claude Code's auto memory](#importing-claude-codes-auto-memory) to keep what matters, with private facts in local knowledge.

## Documentation

- [Command reference](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/reference.md): every command, its options, JSON output, exit codes and the hook adapters
- [Design](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/design.md): contracts, gates, packs, memory and verification in detail
- [Agents at user scope](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/agents-user-scope.md): what each agent reads from your home directory
- [Upgrading](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/upgrading.md) and every [change from the TypeScript Ariadne](https://github.com/r5n-labs/clis/blob/develop/ariadne/docs/changes-from-ts.md)

The `checks` and `invariants` of a task contract are shell commands from the repository, run with the same trust as package scripts, and the trust record does not cover them. Review a repository's `.ari/` before running `ari done` inside it. To report a vulnerability, read the [security policy](https://github.com/r5n-labs/clis/blob/develop/SECURITY.md).

## Build and test

Ariadne needs the Blood toolchain pinned in the repository's `workspace.blood` and clang 16 or later.

```sh
~/.blood/bin/blood pkg fetch        # once per checkout
sh ariadne/scripts/test.sh          # build .build/ari and run every test
sh ariadne/scripts/test.sh -k cli:  # one area
```

## Licence

[Apache 2.0](https://github.com/r5n-labs/clis/blob/develop/LICENSE).
