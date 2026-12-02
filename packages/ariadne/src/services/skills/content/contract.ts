import type { SkillDefinition } from "../template";
import { blocks, FENCE, humanOnly } from "./shared";

export const CONTRACT_SKILL: SkillDefinition = {
  body: blocks(
    [
      "# Write the contract",
      "",
      'The contract (`.ari/tasks/<id>.md`) is what `ari` judges the work by, so write it with the person. Take the criteria from their request; never invent one. `ari new "<title>" --pack <pack> --scope "<globs>"` creates the draft. Choose the pack by the work:',
    ],
    [
      "| Work | Pack |",
      "| --- | --- |",
      "| a new feature | `feature` |",
      "| a defect | `bugfix` |",
      "| a change that keeps behaviour | `refactor` |",
      "| unknown territory, findings first | `spike` |",
      "| a quick, known change | `basic` |",
      "| tests first | `tdd` |",
      "| a specification to approve first | `spec-driven` |",
      "| a design and a review without the structured design | `sdlc` |",
    ],
    [
      "Then complete the front matter:",
      "",
      `${FENCE}markdown`,
      "---",
      "title: Add profile inheritance",
      "pack: feature",
      "scope: [src/profiles/**]",
      "lock: [src/profiles/inheritance.test.ts]",
      "criteria:",
      "  - id: AC-1",
      "    text: A child profile's values override its parent's",
      "    checks: [inheritance]",
      "checks:",
      "  inheritance:",
      "    run: bun test src/profiles/inheritance.test.ts",
      "    expect: pass",
      "invariants: [bun run lint]",
      "---",
      FENCE,
    ],
    [
      "- Criterion ids are `AC-1`, `AC-2` and so on. The design's Acceptance criteria must list exactly these ids.",
      "- Bind every criterion to at least one check, a shell command run from the repository root. Write it so that it fails before the change and passes after; `expect: regression` makes ari prove the failure on the base commit.",
      "- `scope` lists globs: write `src/**`, never `src/`. `lock` keeps the files that define the work, such as tests, unchanged from the start.",
    ],
    [
      "Run `ari ready <id>`; it lists every problem in the contract. `ari start <id>` then needs a clean working tree outside `.ari/`. After the start a changed contract needs a person to run `ari amend`.",
    ],
    humanOnly(),
  ),
  description:
    "Use when a request has to become an ari task contract. Covers choosing the pack, writing scope, lock, criteria and checks, marking the task ready and starting it, and fixing a draft that ari ready rejects.",
  name: "ariadne-contract",
};
