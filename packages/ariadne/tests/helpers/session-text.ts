export const SESSION_RULES = [
  "Rules:",
  "- Change only files inside the active task's scope.",
  "- Read ari's state with 'ari task <id> --json', 'ari next --json', 'ari context', cat or jq, and change files with your editor tool: the shell hook stops a command that can write and names ari's own files under .ari/.",
  "- Run 'ari check' before 'ari done', and fix what it reports.",
  "- Only people decide: never run 'ari approve' or 'ari memory --restore'.",
  `- When you are stuck, run 'ari task <id> --block "<question>"'. File the answer that you suggest, or the reason for a changed contract, with 'ari propose', tell the person the one command that it prints, and stop.`,
];

export const SESSION_MEMORY = [
  "Memory:",
  "- Before you design or decide, run 'ari memory --search <words>'.",
  `- Record what you learn with 'ari note "<text>"'; add '--global --kind <fact|decision|constraint|pattern|gotcha>' for what outlives the task.`,
  `- Run 'ari memory --snapshot --reason "<why>"' before a risky change and before you ask a person to approve a design; after a reset, 'ari memory --snapshots' and 'ari memory --snapshots <id>' print the saved plan.`,
  "- Never put tokens or credentials into a note, and put private host names and personal data only into 'ari note --local \"<text>\"', which stays in this clone: .ari/tasks/ and .ari/knowledge/ are committed, and the sleep pass can promote notes into knowledge.",
];

export const AGENTS_BLOCK = [
  "<!-- ari:begin -->",
  "## Ariadne",
  "",
  "This repository tracks work as Ariadne (`ari`) tasks. Work in this loop:",
  "",
  "1. Run `ari next` and follow the one action it prints.",
  "2. Change only files inside the active task's `scope`.",
  "3. Run `ari check` to evaluate the current stage's gates.",
  "4. Run `ari done`; it records evidence and advances. Fix what it reports and run it again.",
  "",
  "ari is this project's memory: record what you learn with `ari note \"<text>\"` (`--global` for the whole project) and reload a task's context with `ari context`. Never record tokens or credentials, and record private host names and personal data only with `ari note --local`, which stays in this clone: `.ari/tasks/` and `.ari/knowledge/` are committed.",
  "Before you ask a person to approve a design, run `ari memory --snapshot`.",
  'If you are stuck, run `ari task <id> --block "<question>"`, file the answer that you suggest, or the reason for a changed contract, with `ari propose`, tell the person the one command that it prints, and stop. Only people decide: never run `ari memory --restore`, and start `ari approve` only when the session start says that you may.',
  "Under `.ari/`, edit only the active task's design (`.ari/designs/<id>.md`), and its contract (`.ari/tasks/<id>.md`) only when the stage asks for it. `ari --help --json` describes every command.",
  "<!-- ari:end -->",
].join("\n");
