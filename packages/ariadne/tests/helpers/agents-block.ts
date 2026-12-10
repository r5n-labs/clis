const BLOCK_BEGIN = "<!-- ari:begin -->";
const BLOCK_END = "<!-- ari:end -->";

export const PREVIOUS_AGENTS_BLOCK = [
  BLOCK_BEGIN,
  "## Ariadne",
  "",
  "This repository tracks work as Ariadne (`ari`) tasks. Work in this loop:",
  "",
  "1. Run `ari next` and follow the one action it prints.",
  "2. Change only files inside the active task's `scope`.",
  "3. Run `ari check` to evaluate the current stage's gates.",
  "4. Run `ari done`; it records evidence and advances. Fix what it reports and run it again.",
  "",
  'Record learnings with `ari note "<text>"` and reload context with `ari context`. If you are stuck, ask a human with `ari block <id> --reason "<question>"`.',
  "When your work is finished, remove the worktree and the branch you created for it, local branches included. Never remove a worktree you did not create, one with uncommitted changes or one that a process still uses.",
  "When the task's pack starts with a design stage (the `feature` and `sdlc` packs), the design in `.ari/designs/<id>.md` comes first and a person approves it: run `ari snapshot` before you ask, and never run `ari approve` yourself.",
  "Skills for designing, writing contracts, implementing, reviewing and memory (`ariadne`, `ariadne-design`, `ariadne-contract`, `ariadne-implement`, `ariadne-review`, `ariadne-memory`) load on demand from `.claude/skills`, `.agents/skills`, `.gemini/skills` or `.cursor/skills`; `ari skills list` shows them.",
  "Edit task contracts (`.ari/tasks/*.md`) and designs, never other files under `.ari/`: ari writes them. `ari --help --json` describes every command.",
  BLOCK_END,
].join("\n");
