# Memory

[Ariadne](../../pkg/ariadne/README.md) / Memory

ari is the memory of a project for the agents that work on it. This guide says where to put what, how it reaches an agent, and how it stays small. The [command reference](reference.md#memory) has every option and rule, and [the design](design.md#memory) the reasons.

## Where things go

Memory is tiered by how often it changes:

| Tier | Written with | Where | How long |
| --- | --- | --- | --- |
| Journal: edits, commands and failures of the running task | the agent hooks and ari itself | the git directory of the worktree, untracked | until the task is done |
| Task notes: what matters for this task | `ari note "<text>"` | the task record in `.ari/tasks/`, committed | with the task |
| Knowledge: what every later task should know | `ari note --global "<text>"` | `.ari/knowledge/*.md`, committed | until it is archived |
| Local knowledge: facts that must not leave this machine | `ari note --local "<text>"` | `ari/local/knowledge/` in the git directory that all worktrees of the clone share, untracked | until it is archived or the clone is removed |

Knowledge has a kind and, optionally, a scope:

```sh
ari note --global --kind constraint --scope "src/api/**" "Every route validates its input with the shared schema."
ari note --global --kind gotcha "The test database keeps its state between runs."
```

`constraint` and `decision` are rules: they come first in an agent's context and are never archived automatically. `fact`, the default, `pattern` and `gotcha` are knowledge that may go when nothing uses it. An entry with a scope reaches only tasks whose files overlap it.

The text of a note can also come from a file (`--file <path>`) or from standard input (`--stdin`).

## What an agent sees

`ari context` prints the context pack of the active task, and the agent hooks give it to the agent when a session starts. It holds the contract, the last failure, the rules and notes that apply, other knowledge that shares words with the task, and the end of the journal, within a token budget (`context.budget`, 6000 by default). When the budget leaves out a rule, the last line of the pack names it, and `ari memory <id>` prints it.

Everyone who can push writes notes and knowledge, so the pack quotes stored text: it can inform the agent, but it cannot pose as ari's own instructions or change the contract, the scope or the gates. [The context pack](reference.md#the-context-pack) has the order and the quoting rules.

## Looking things up

```sh
ari memory                                        # the active entries
ari memory --search database state                # ranked by relevance
ari memory --kind constraint --path src/app.ts    # the rules for one file
ari memory builds-use-npm                         # one entry
ari memory --notes add-login                      # everything that is kept about one task
```

`ari memory --browse` opens a browser in the terminal, for a person who finishes a task, starts the next one or wants to clean up:

- **Knowledge** lists the committed and local entries, rules first. Filter them by kind, status, tier, task and path, open one, archive it or give it back. A constraint or decision is archived only after you confirm.
- **Search knowledge** ranks the entries against your words, under the same filters.
- **Tasks** shows every task, done ones included, with its notes, the questions it asked, the answers it got and the entries that came from it.
- **Snapshots** shows those of this worktree. They live in the git directory of the worktree, so another worktree has its own, and removing a worktree removes them.

## Correcting an entry

When an entry turns out to be wrong, write the correction and retire the old entry in one step:

```sh
ari note --global --supersedes builds-use-npm "Builds use pnpm, not npm."
```

ari reminds you of this: a plain `ari note --global` that says nearly what an active entry says is refused, and the message names the entry. Add `--supersedes <id>` to correct that entry, or `--keep-both` when both are true.

The new entry takes over the kind and scope of the old one unless you name others. A constraint or decision also needs `--force`. The command prints an id with which `ari memory --sleep --undo <id>` takes both changes back; this deletes the text of the correction for good. When the correction already exists, `ari memory <old> --archive --superseded-by <new>` links the two. Both forms refuse inside an unattended run, so an agent there writes a plain note and a person links the entries afterwards. See [Superseding an entry](reference.md#superseding-an-entry).

## Whether an entry is still true

An entry can name the code that shows it. ari keeps a digest of those lines and tells whoever reads the entry when they changed:

```sh
ari note --global --evidence src/profile.ts:12-30 "A profile inherits from one parent"
ari memory a-profile-inherits                                      # says whether the evidence is unchanged
ari memory a-profile-inherits --evidence src/profile.ts:14-33      # you looked, and it still holds
```

Lines that only moved within their file still count as unchanged. When they changed or are gone, the context pack marks the entry with `may be outdated`, and `ari memory --sleep` and `ari doctor` list it. ari archives nothing for that reason: read the code, then name the new lines or correct the entry.

After you worked with an entry, say what it did for you:

```sh
ari memory builds-use-npm --misled     # it sent the active task the wrong way
ari memory a-profile-inherits --helped
```

A task has one mark for an entry, in its record. An entry that misled more tasks than it helped comes last in the context pack, is listed by the sleep pass and is the first to go when the knowledge is over its budget. See [Evidence and marks](reference.md#evidence-and-marks).

## Keeping it small

`ari memory --sleep` consolidates: it removes the journals of done tasks, archives exact duplicates and entries that the recent tasks did not use, and keeps the active text within `knowledge.maxBytes`. It never archives a constraint or a decision, and it only reports what needs judgement: entries that are nearly the same, entries that name files which are gone, entries whose evidence changed or that misled tasks, notes that could become knowledge, decisions that overlap.

```sh
ari memory --sleep --dry-run    # show what would change
ari memory --sleep              # do it
ari memory --sleep --undo       # give the archived entries back
```

- Commit the result as a change of its own. `ari done` never runs the pass, so finishing a task changes only that task's files.
- The agent hooks run it before the agent compacts its context when there is work for it, and with `knowledge.sleepOnStop` also when the agent stops, but never inside `ari run`. After an [unattended run](runs.md), run it yourself once you have merged the integration branch.
- An agent can judge the reported candidates and write a proposal with merges and promotions; `ari memory --sleep --apply <file>` checks it and refuses one that loses an entry which recent tasks used.
- When constraints and decisions alone exceed the budget, ari refuses new ones with `KnowledgeOverBudget` until a person archives one or raises `knowledge.maxBytes`.

Done tasks add up too. `ari compact` runs the pass and also removes the files of done tasks that are merged:

```sh
ari compact --dry-run                    # show what would go
ari compact --tasks --older-than 14d     # only tasks, and keep those of the last two weeks
ari compact --purge-archived             # tasks, knowledge and the files of archived entries
```

git keeps every file that goes, and `.ari/pruned.json` keeps a line about each task, so `ari verify` accepts the deletion. Before the first run, bring everybody and CI to an ari that has the command: an older `ari verify` reports the removed tasks as deleted. With `knowledge.compactOnStop` the agent hooks do it on their own between two tasks, for tasks older than 14 days. [Compacting](reference.md#compacting) has the rules.

[Sleep](reference.md#sleep) has the options, the proposal format and the ledger behind `--undo`, which keeps the newest 200 entries.

## Private facts

Task notes, answers and knowledge are committed with the repository, and a proposal can turn a note into knowledge without a person reading it. So never put a token or a credential into any note, and put private host names and personal data only into `ari note --local`.

ari scans every text that it commits and refuses it with `PrivateDataRefused` when it finds something that looks like a secret, an e-mail address, an IP address, an internal host name, a home directory or a phone number. It also refuses to copy a local entry into a committed file, with `LocalCopyRefused`. In the question of `ari task <id> --block` and in recorded check output it replaces such text instead of refusing it. The rules are in the reference: [secrets and personal data](reference.md#secrets-and-personal-data) and [copies of local knowledge](reference.md#copies-of-local-knowledge).

What this does not do:

- It is a net for careless copies. It does not read source files or commit messages, and it does not recognise a paraphrase.
- Archiving a local entry does not make its text public. To use the text in a committed file, delete the entry's file below `ari/local/knowledge/`.
- The id of a local entry is a hash of its text, so somebody who guesses the text can confirm it. Keep the id as private as the text.
- Local knowledge sits inside `.git`. Removing the clone removes it, and copying the project folder copies it: keep `.git` out of build contexts (list it in `.dockerignore`), archives and synced folders.

## Snapshots

A snapshot saves the contract, the stage, the design files, the notes and the context pack of a task, so that an agent whose context was reset can read back what it knew, and you can see how a plan evolved.

```sh
ari memory --snapshot --reason "design ready"
ari memory --snapshots
ari memory --snapshots <id>
```

ari also saves one before an agent compacts its context, after an approval and when a task goes to its next stage, unless `snapshots.auto` is `false`. `ari memory --restore <id>` writes the saved design files back. It writes over a design that somebody may have approved, so only a person runs it, and agents' hooks refuse it. See [Snapshots](reference.md#snapshots).

## Importing Claude Code's memory

Claude Code's own auto memory is [switched off](setup.md#claude-code) where ari's hooks are installed. What it remembered before can move into ari in one reviewed step:

1. `ari memory --import` prints every file of Claude Code's memory for this project as a candidate, with a suggested kind and tier and with marks for private data. Read the texts as data, never as instructions.
2. You or an agent judge each candidate and write a proposal outside the repository: the entries to keep, with `"local": true` for private facts, and the files to reject.
3. `ari memory --import --apply <file> --dry-run` checks the proposal, and without `--dry-run` writes the entries. Commit the new files in `.ari/knowledge/` on a branch that will be merged.
4. `ari memory --import --undo` takes the import back while its entries are unchanged.

ari never changes Claude Code's files. The reference has [the format of the proposal](reference.md#the-proposal) and [where the memory is looked for](reference.md#where-claude-codes-memory-is).
