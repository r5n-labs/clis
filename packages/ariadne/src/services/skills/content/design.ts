import type { SkillDefinition } from "../template";
import { blocks, humanOnly } from "./shared";

export const DESIGN_SKILL: SkillDefinition = {
  body: blocks(
    [
      "# Design a feature",
      "",
      "Use this when a feature needs a design, or when `ari next` says the task is in its design stage. The design is `.ari/designs/<id>.md`. `ari check` reads its structure, never its meaning, so the meaning is your job.",
    ],
    [
      "## Steps",
      "",
      "1. Search before you design: `ari knowledge search <query>`. Note the id of every entry that matters.",
      '2. With no task yet, run `ari new "<title>" --pack feature`, write the contract with the person (`ariadne-contract`), then `ari ready <id>` and `ari start <id>`. The contract comes first because the design must trace to its criteria `AC-1`, `AC-2` and so on.',
      "3. Fill the sections of the design in order. Problem. Context: one `- <knowledge id>: why it matters` line for each entry you consulted. Options: at least two, each with its cost. Decision: the option, and why it beats the others. Acceptance criteria: one `- AC-n: text` line for each criterion of the contract, no more and no fewer. Scope. Risks and open questions (`None` if there are none). Replace every placeholder.",
      "4. When a choice is the person's (a trade-off, a missing requirement, a risk to accept), ask one question at a time and wait. Never invent requirements.",
      "5. Run `ari check` until the artifact gate passes. It lists every empty or missing section and every criterion id that differs.",
      '6. Run `ari snapshot --reason "design ready"`, then stop and ask the person to run `ari approve <id>`. Editing the design after approval voids it.',
      '7. After approval, run `ari done`, and record the decision: `ari note --global --kind decision "<what was decided and why>"`.',
    ],
    [
      "A criterion the design needs but the contract lacks is a change to the contract: ask a person to run `ari amend`. When ari's MCP server is connected, `ari_check`, `ari_snapshot`, `ari_note` and `ari_done` do the same and return the same documents.",
    ],
    humanOnly(),
  ),
  description:
    "Use when asked to design, plan or scope a feature, or when an ari task is in a design stage (the feature or sdlc pack). Fills .ari/designs/<id>.md section by section until ari check passes, then asks a person to approve it.",
  name: "ariadne-design",
};
