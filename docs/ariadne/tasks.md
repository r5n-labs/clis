# Tasks and decisions

[Ariadne](../../pkg/ariadne/README.md) / Tasks and decisions

This guide follows a task from its contract to the end, shows the packs, and explains what only a person decides and how. The [command reference](reference.md#tasks) has every option and JSON field, and [the design](design.md#task-contract) every rule.

## The contract

`ari task --new "<title>"` writes `.ari/tasks/<id>.md` from a template, with an id made from the title. The front matter is what ari checks; the text below it tells the agent what to do.

```markdown
---
title: "Add profile inheritance"
pack: "tdd"
scope: ["src/profiles/**", "docs/profiles.md"]
lock: ["src/profiles/schema.json"]
depends: ["split-the-profile-parser"]
criteria:
  - id: "AC-1"
    text: "The values of a child profile override those of its parent"
    checks: ["inheritance"]
checks:
  inheritance:
    run: "npm test -- inheritance"
    timeout: 120
invariants:
  - "npm run lint"
budget:
  attempts: 3
---
Profiles may declare `extends`. Merge the parent before the child.
```

| Key | Meaning |
| --- | --- |
| `scope` | Globs of the files that the task may change. A file outside them fails the stage |
| `lock` | Globs of files that must stay byte for byte as they are. A file that the task changes belongs in `scope`, also when [other tasks change it too](runs.md#run-it-and-take-the-result) |
| `depends` | Tasks that must be done first |
| `criteria` | What must be true at the end; each criterion names the checks that prove it |
| `checks` | Shell commands with an exit status. `expect` is `pass` unless you say `fail` or `regression` |
| `invariants` | Commands that must always pass, such as the linter |
| `budget.attempts` | How many failed `ari done` block the task; 3 by default |
| `priority`, `labels` | Optional: the order of the ready tasks, and groups for `ari task --label` ([priority and labels](reference.md#priority-and-labels)) |

Write the contract before you start the task. `ari task <id> --start` freezes it, together with the locked files and the gates of the pack, and needs a working tree without uncommitted changes outside `.ari/`.

## From start to done

| Step | Command | What happens |
| --- | --- | --- |
| Ask what to do | `ari next` | Prints exactly one next action |
| Start | `ari task <id> --start` | Marks a draft as ready and starts it in this worktree, which holds one task at a time |
| Work | | Change only files inside the scope |
| Look | `ari check` | Evaluates the gates of the stage and records nothing |
| Test the tests | `ari check --mutants 10` | Only when you ask: alters ten changed lines, one at a time in a copy, and names those that [no check notices](reference.md#whether-the-checks-notice-a-wrong-line---mutants) |
| Finish the stage | `ari done` | Records the evidence and goes to the next stage, or prints every failing gate with its output |
| Remember | `ari note "<text>"` | Adds a note to the task; see [Memory](memory.md) |
| Ask a person | `ari task <id> --block "<question>"` | Blocks the task until a person answers |
| Reload | `ari context` | Prints what an agent needs to go on after its context was reset |

`ari done` ends in one of a few ways, and only failed work costs an attempt:

| Outcome | Meaning | Attempt |
| --- | --- | --- |
| `advanced`, `done` | The stage passed; the task goes on or is finished | none |
| `failed` | A check, the scope, a design or a reviewer's verdict failed the work | one; the last one of the budget blocks the task |
| `waiting` | Only a person's approval is missing | none |
| `unavailable` | A review agent gave no verdict; run `ari done` again later | none, and nothing is recorded |
| `blocked` | The budget is spent, or a reviewer asks a question | none for a question |

Commit the files of the task, `.ari/tasks/<id>.md` and `.ari/tasks/<id>.json` with the work they belong to. The record holds the evidence that [CI compares](setup.md#ci) with git history.

## Packs

A pack is a method written as data: ordered stages, each with an instruction and gates.

| Pack | Stages |
| --- | --- |
| `basic` | implement |
| `sdlc` | design (a design document and an approval), implement, review (runs every check again) |
| `tdd` | red (the checks must fail), green, refactor (tests unchanged) |
| `bugfix` | reproduce, fix (a regression check fails on the base commit and passes now) |
| `spec-driven` | specify (approved), implement |
| `refactor` | refactor (tests unchanged) |
| `spike` | explore (a write-up in `.ari/designs/`) |
| `feature` | design (a structured design whose criteria are the contract's, and an approval), implement, review |

`ari install --pack tdd` sets the default of the repository, and `ari task --new "<title>" --pack bugfix` chooses one for a task. A project adds its own packs in `.ari/packs/<name>.yaml`; the reference has [the format](reference.md#pack-files), and the design [the gates of every built-in pack](design.md#packs).

### Design a feature

With the `feature` pack a person reads and approves a design before anything is built.

1. Create the task, and write the contract first, because the design has to list exactly the criteria of the contract (`AC-1`, `AC-2` and so on):

   ```sh
   ari task --new "Add profile inheritance" --pack feature --scope "src/profiles/**"
   # fill in the criteria and checks of .ari/tasks/add-profile-inheritance.md, then
   ari task add-profile-inheritance --start
   ```

2. `ari task --new` has also written a template, `.ari/designs/add-profile-inheritance.md`. The agent fills in its sections, and `ari check` names every section that is still empty and every criterion that differs from the contract.
3. `ari memory --snapshot --reason "design ready"` saves the plan.
4. The agent runs `ari done`, which reports that the stage waits for a person.
5. You read the design and run `ari approve add-profile-inheritance`. The approval holds for the files as they are now, so any later change needs a new one.
6. The agent runs `ari done` again and goes on with the stages implement and review.

The check of the design is structural: it finds an empty section and a forgotten criterion. Whether the design is good is your decision.

## What a person decides

`ari approve` is the command for every decision that only a person makes. Agents never run it: their hooks refuse it, and it refuses inside an unattended run.

| Decision | Command |
| --- | --- |
| Everything that waits, in every worktree of the repository | `ari approve` |
| Approve the stage of a task | `ari approve <id>` |
| Answer a blocked task | `ari approve <id> --answer "<text>"` |
| Accept a changed contract, pack or gate setting | `ari approve <id> --contract --reason "<text>"` |
| Trust the commands that `.ari/` starts | `ari approve --config`, then `ari approve --config --yes` ([Trust](reference.md#trust)) |

An answer is kept as a note of the task and as a `decision` in the project's knowledge, so the same question is not asked twice.

A done task stays done. When one of its checks pins something that later work changed on purpose, a person can accept a change of its checks, invariants and criteria with `--contract --reason`. Anything else needs a new task.

### Agents write, people decide

An agent can prepare the text of a decision, so that you only confirm it:

```sh
ari propose add-login --answer "Signed cookies"
ari propose add-login --contract --reason "The scope lacks the migration"
```

A proposal records nothing. It waits in the git directory, where every worktree sees it, and `ari propose` prints the one short command for you. `ari approve` without an id then shows what waits. In a terminal you pick the items, see every decision in full on one screen and confirm once. Without a terminal it prints the list:

```text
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

A code stands for the item exactly as it was listed. When a text, a contract or a file has changed since, the code is unknown and nothing is recorded. The proposed text is untrusted: read it before you confirm. See [the approvals inbox](reference.md#the-approvals-inbox) and [`ari propose`](reference.md#ari-propose-id---answer-text----contract---reason-text---onto-ref----withdraw-json).

### How you confirm

Before ari records anything it shows the decision and asks for the strongest confirmation that the machine offers:

1. **A security key**, when your global git configuration signs with an `sk-` key: touch it.
2. **Touch ID**, on a Mac with an enrolled finger: a system dialog names the decision and the task.
3. **A key press in a terminal** otherwise: `y` confirms, any other key records nothing.

The first two need no terminal, so they also work from Claude Code with its `!` prefix. No option skips the confirmation, and ari never falls back to a weaker method when one fails. When the task or its files changed while the question was open, ari refuses and records nothing. A key press slows an agent down but does not stop one that fakes a terminal; `~/.ari/confirm.json` can [require a key or Touch ID](reference.md#ari-approve-id---accept-codes----answer-text----contract---reason-text---onto-ref----config---yes----revoke-json).

### Let an agent open the dialog

With a security key or Touch ID you can leave the typing to the agent:

```sh
ari install --presence     # once, in your own terminal; confirm with a touch
ari uninstall --presence   # take it back
```

After that an agent may run exactly `ari approve` and `ari approve --accept <code>`. It opens the dialog, and you touch the key or the sensor. Every other form stays with people, agents of `ari run` may open nothing, and a key press in a terminal no longer records an approval, an answer or an accepted contract on this machine, because an agent could send it. [The reference](reference.md#letting-agents-start-the-approval-dialog---presence) has the details.

## Signed decisions

An approval in a task record is text in a file, and an agent can write files. A signature is the one thing in the record that it cannot make. When git already signs your commits with SSH, turn signing on in a terminal:

```sh
ari install --signing --dry-run
ari install --signing
```

This lists your public key in `.ari/allowed_signers` and sets `decisions.signing` to `required` in `.ari/config.json`. The plan names the fingerprint of your key; check it. Commit both files, protect them with a CODEOWNERS entry, and let every other person add their key the same way. From then on `ari approve` signs each decision as git signs a commit, `ari done` counts only signed approvals, and `ari verify --base <ref>` in CI fails every new decision without a valid signature. CI reads the policy and the keys from `<ref>`, so a branch cannot add its own.

- You need OpenSSH 8.8 or later, on your machine and in CI.
- Turn signing on between tasks, because the earlier decisions of a running task are unsigned.
- To revoke or rotate a key, put `valid-before` on its line instead of deleting it, so that what it signed can still be checked.
- An agent that runs as you can use a key without a passphrase, or one in an ssh-agent that does not ask. Use an `sk-` key made without `-O no-touch-required`, or `ssh-add -c`.

`ari doctor` warns while signing is off, and says why you cannot sign on this machine. See [Signed decisions](reference.md#signed-decisions) and [Requiring signed decisions](reference.md#requiring-signed-decisions---signing) in the reference.
