import type { SkillDefinition } from "../template";
import { blocks, humanOnly } from "./shared";

export const MEMORY_SKILL: SkillDefinition = {
  body: blocks(
    [
      "# Memory",
      "",
      "Memory is files that ari keeps: task notes, the journal, `.ari/knowledge/*.md` and the ledgers under the git directory. Use the commands; never edit `.ari/knowledge/**`, `.ari/tasks/*.json` or a ledger.",
    ],
    [
      "## Read",
      "",
      "- Before you design or decide: `ari knowledge search <query>`, and `ari knowledge show <id>` for one entry.",
      "- After your context was reset or compacted: `ari context` prints the active task's contract, notes and relevant knowledge within a token budget (`--budget <tokens>` changes it). `ari snapshot list` then `ari snapshot show <id>` print the plan and context pack as last saved.",
    ],
    [
      "## Write",
      "",
      '- `ari note "<text>"` adds a note to the active task: progress, a finding, a dead end.',
      '- `ari note --global --kind <kind> "<text>"` adds project knowledge that outlives the task. The kinds are `fact` (how things are), `decision` (what was chosen, and why), `constraint` (a rule that must hold), `pattern` (how it is done here) and `gotcha` (a trap that cost time). One idea per entry, in plain words. `--scope "<globs>"` ties it to files.',
      "- Never write a secret, a token or a credential into a note.",
    ],
    [
      "## Housekeeping",
      "",
      "`ari sleep --if-due` consolidates memory when it is due and does nothing otherwise; every pass is logged and `ari sleep --undo` reverses the last one. `ari snapshot` saves the plan before a risky change, and identical state writes nothing.",
    ],
    humanOnly(),
  ),
  description:
    "Use when you learn something worth keeping, before you design or decide, and after your context was reset or compacted. Covers ari note and its kinds, ari knowledge search, ari context, ari snapshot show and ari sleep.",
  name: "ariadne-memory",
};
