import type { SkillDefinition } from "../template";
import { blocks, humanOnly } from "./shared";

export const IMPLEMENT_SKILL: SkillDefinition = {
  body: blocks(
    [
      "# Implement the task",
      "",
      "Run `ari next` and obey the one action it prints; `ari show <id>` prints the stage and its instruction. Change only files inside the contract's `scope`, and never a locked one.",
    ],
    [
      "| Pack and stage | What to do |",
      "| --- | --- |",
      "| `basic` implement | make the checks of every criterion pass |",
      "| `tdd` red | write failing tests for each criterion, and do not implement |",
      "| `tdd` green | the smallest change that passes; do not edit the tests |",
      "| `tdd` refactor | improve the code, checks green, tests unchanged |",
      "| `bugfix` reproduce | write a regression check that fails because of the bug; do not fix it |",
      "| `bugfix` fix | fix it: the check passes here and still fails on the base commit |",
      "| `refactor` refactor | restructure without changing behaviour; tests unchanged |",
      "| `feature` or `sdlc` implement | implement the approved design until every check passes |",
    ],
    [
      '1. Work in small steps. Before you change the plan or the design, run `ari snapshot --reason "<why>"`; it saves the plan and the context pack, not code.',
      "2. Run `ari check` after each step. It runs the stage's gates and records nothing; fix what it reports.",
      "3. Run `ari done` only when `ari check` passes. A failed `ari done` spends one of the task's attempts (3 by default), and the task blocks when they run out.",
      '4. When you are stuck, or the contract looks wrong, run `ari block <id> --reason "<question>"` and stop. Do not widen the scope, edit a locked file or weaken a check to pass a gate.',
      '5. A surprise that cost you time is worth a line: `ari note "<text>"`, or `ari note --global --kind gotcha "<text>"` for the project.',
      "6. The last stage of `feature` and `sdlc` is review: load `ariadne-review`.",
    ],
    humanOnly(),
  ),
  description:
    "Use when an ari task is in an implement stage, or runs the basic, tdd, bugfix or refactor pack. Covers following ari next, staying in scope, running ari check before ari done, and blocking the task instead of weakening a gate.",
  name: "ariadne-implement",
};
