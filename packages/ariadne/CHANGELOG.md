# @r5n/ariadne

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
