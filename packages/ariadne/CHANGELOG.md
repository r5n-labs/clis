# @r5n/ariadne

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
