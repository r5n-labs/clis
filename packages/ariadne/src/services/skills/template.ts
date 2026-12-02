export const SKILL_NAME = "ariadne";
export const SKILL_FILE = "SKILL.md";
export const SKILL_MARKER = "<!-- ari:managed by 'ari skills install'; 'ari skills uninstall' removes it -->";

const FENCE = "```";

const FRONT_MATTER = [
  "---",
  `name: ${SKILL_NAME}`,
  "description: Work through this repository's Ariadne (ari) tasks, whose contracts, gates and memory the ari CLI keeps. Use it whenever the repository has an .ari/ directory, before changing code there, and when asked to pick up, check, finish or write an ari task.",
  "---",
];

const INTRODUCTION = [
  "# Ariadne",
  "",
  "This repository tracks work as Ariadne tasks. A task's contract (`.ari/tasks/<id>.md`) says what \"done\" means, and `ari` decides when it is done by running the contract's checks itself. Never report a task as finished on your own word: only `ari done` finishes a stage.",
];

const LOOP = [
  "## The loop",
  "",
  "1. Run `ari next` and follow the one action it prints.",
  "2. Change only files inside the active task's `scope`. Files the contract locks must stay byte-identical.",
  "3. Run `ari check` to evaluate the current stage's gates. It records nothing.",
  "4. Run `ari done`. It records the evidence and advances to the next stage, or prints every failing gate with its output and exits 1. Fix what it reports and run it again.",
  "",
  "Repeat until `ari done` reports `done`. Each failed `ari done` spends an attempt, and a spent budget (3 by default) blocks the task for a person, so run `ari check` first. Add `--json` to any of these commands for one JSON document on stdout. `ari show <id>` prints a task with its stage and instruction, and `ari list` lists the tasks.",
  "",
  "When ari's MCP server is connected, the tools `ari_next`, `ari_check`, `ari_done` and the others do the same and return the same JSON documents.",
];

const CONTRACT = [
  "## Writing a contract",
  "",
  '`ari new "<title>" --scope "src/feature/**"` creates a draft contract. Complete its YAML front matter:',
  "",
  `${FENCE}markdown`,
  "---",
  "title: Add profile inheritance",
  "pack: basic",
  "scope:",
  "  - src/profiles/**",
  "lock:",
  "  - src/profiles/inheritance.test.ts",
  "criteria:",
  "  - id: AC-1",
  "    text: A child profile's values override its parent's",
  "    checks: [inheritance]",
  "checks:",
  "  inheritance:",
  "    run: bun test src/profiles/inheritance.test.ts",
  "    expect: pass",
  "invariants:",
  "  - bun run lint",
  "---",
  "What the implementer should know.",
  FENCE,
  "",
  "- `scope` lists globs of the files the task may change. Write `src/**`, never `src/`.",
  "- Bind every criterion to at least one check. A check is a shell command run from the repository root.",
  "- `lock` keeps files, such as the tests that define the work, unchanged from `ari start` onwards.",
  "- `pack` chooses the stages: `basic`, `sdlc`, `tdd`, `bugfix`, `spec-driven`, `refactor`, `spike` or `feature`.",
  "",
  "Then `ari ready <id>` validates the contract and `ari start <id>` starts the task in this worktree. Starting needs a clean working tree outside `.ari/`.",
];

const GATES = [
  "## What the gates mean",
  "",
  "| Gate | Passes when |",
  "| --- | --- |",
  "| `criteria` | every criterion names a check that exists |",
  "| `checks` | each selected check exits as the stage expects; in a `tdd` red stage they must fail |",
  "| `invariants` | every invariant command exits 0 |",
  "| `scope` | every file changed since the task started matches the scope |",
  "| `locked` | the locked files are unchanged |",
  "| `tests-unchanged` | the test files in the scope are unchanged since the stage started |",
  "| `regression` | each regression check fails on the base commit and passes now |",
  "| `artifact` | a file such as `.ari/designs/<id>.md` exists with enough content |",
  "| `approval` | a person approved the stage and nothing has changed since |",
  "| `review` | the review command, or the review agent's verdict, passed the change; `ari review` shows that verdict first and records nothing |",
  "| `command` | the pack's command exits 0 |",
  "",
  "When `ari check` reports `contractChanged` or `gatesChanged`, the contract or the gates differ from the ones frozen at start, and `ari done` refuses. Ask a person to amend the task.",
];

const MEMORY = [
  "## Memory",
  "",
  '- `ari note "<text>"` adds a note to the active task.',
  '- `ari note --global --kind pattern "<text>"` adds project knowledge that outlives the task; the kinds are `fact`, `decision`, `constraint`, `pattern` and `gotcha`.',
  "- `ari knowledge search <query>` finds project knowledge, and `ari knowledge show <id>` prints one entry.",
  "- `ari context` prints the active task's context pack: the contract, its notes and the relevant knowledge, within a token budget. Run it after your context is reset or compacted.",
];

const HUMAN_ONLY = [
  "## What only people do",
  "",
  "- `ari approve`, `ari amend`, `ari resolve` and `ari trust` are for people. Never run them; ask instead.",
  "- When a command fails with `ConfigNotTrusted`, the configuration's commands are not trusted on this machine yet. Ask a person to run `ari trust`; never set `ARI_TRUST_CONFIG` yourself.",
  '- When you are stuck, or the contract looks wrong, run `ari block <id> --reason "<question>"` and stop.',
  "- Never edit `.ari/config.json`, `.ari/tasks/*.json` or `.ari/knowledge/**`: ari writes them. Edit only contracts (`.ari/tasks/*.md`) and designs (`.ari/designs/**`).",
  "- Never skip the git hooks with `git commit --no-verify`.",
  "",
  "`ari --help --json` describes every command and option.",
];

export function skillText(): string {
  const sections = [INTRODUCTION, LOOP, CONTRACT, GATES, MEMORY, HUMAN_ONLY].map((lines) => lines.join("\n"));
  return `${[...FRONT_MATTER, SKILL_MARKER, ""].join("\n")}\n${sections.join("\n\n")}\n`;
}
