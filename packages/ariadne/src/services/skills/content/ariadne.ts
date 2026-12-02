import type { SkillDefinition } from "../template";
import { blocks } from "./shared";

export const ARIADNE_SKILL: SkillDefinition = {
  body: blocks(
    [
      "# Ariadne",
      "",
      'This repository tracks work as Ariadne tasks. A task\'s contract (`.ari/tasks/<id>.md`) says what "done" means, and `ari` runs its checks. Never call a task finished on your own word: only `ari done` finishes a stage.',
    ],
    [
      "## The loop",
      "",
      "1. Run `ari next` and follow the one action it prints.",
      "2. Change only files inside the task's `scope`. Locked files stay byte-identical.",
      "3. Run `ari check` to evaluate the stage's gates. It records nothing.",
      "4. Run `ari done`. It records the evidence and advances, or prints every failing gate and exits 1.",
      "",
      "A failed `ari done` spends an attempt (3 by default), and a spent budget blocks the task for a person, so run `ari check` first. The MCP tools `ari_next`, `ari_check` and `ari_done` return the same JSON as the commands.",
      "",
      "Also: `ariadne-design`, `ariadne-contract`, `ariadne-implement`, `ariadne-review`, `ariadne-memory`.",
    ],
    [
      "## What the gates mean",
      "",
      "| Gate | Passes when |",
      "| --- | --- |",
      "| `criteria` | each criterion names an existing check |",
      "| `checks` | each selected check exits as expected |",
      "| `invariants` | every invariant exits 0 |",
      "| `scope` | every changed file is in scope |",
      "| `locked` | locked files are unchanged |",
      "| `tests-unchanged` | test files in scope are unchanged in the stage |",
      "| `regression` | a regression check fails on the base commit, passes now |",
      "| `artifact` | the file has enough bytes; `sections`: each listed `##` section has a body; `traceable`: its `AC-n` ids are the contract's |",
      "| `approval` | a person approved, and nothing changed since |",
      "| `review` | the reviewer passed the change |",
      "| `command` | the pack's command exits 0 |",
      "",
      "`contractChanged` or `gatesChanged` in `ari check` means the frozen contract or gates differ and `ari done` refuses: ask a person to amend.",
    ],
    [
      "## What only people do",
      "",
      "- `ari approve`, `ari amend`, `ari resolve` and `ari trust` are for people: ask instead. So is `ari snapshot restore` over an approved design.",
      "- On `ConfigNotTrusted`, ask a person to run `ari trust`; never set `ARI_TRUST_CONFIG`.",
      '- Stuck, or the contract is wrong: `ari block <id> --reason "<question>"`, then stop.',
      "- Never edit `.ari/config.json`, `.ari/tasks/*.json` or `.ari/knowledge/**`, and never use `git commit --no-verify`.",
    ],
  ),
  description:
    "Work through this repository's Ariadne (ari) tasks, whose contracts and gates the ari CLI keeps. Use it whenever the repository has an .ari/ directory, before changing code there, and to pick up, check or finish a task.",
  name: "ariadne",
};
