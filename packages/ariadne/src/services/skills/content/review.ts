import type { SkillDefinition } from "../template";
import { blocks, humanOnly } from "./shared";

export const REVIEW_SKILL: SkillDefinition = {
  body: blocks(
    [
      "# Review the change",
      "",
      "`ari review` has the configured review agent judge the change in a temporary copy and prints its verdict and findings. It changes and records nothing. `ari done` in a review stage runs the review gate: it passes when the review command exits 0 or the review agent answers `pass`, and with neither configured a person approves.",
    ],
    [
      "1. Run `ari check` first; review a change whose gates already pass.",
      "2. Run `ari review`. Exit 1 means it failed, and any doubt fails it (an unreadable answer, a timeout, a changed file).",
      "3. Fix every `critical` and `major` finding, which block, then run `ari review` again. Fix a `minor` one when it is cheap, otherwise say why you left it in `ari note`. An `info` finding needs no action.",
      '4. Never edit the contract or the review configuration to get a pass. When the review is wrong, say so with `ari block <id> --reason "<question>"`.',
      "5. When it passes, run `ari done`.",
    ],
    [
      "## Argus candidates",
      "",
      "With `review.argus` configured, or `ari review --argus`, the review prompt lists candidates from a decision model. They are leads, never findings: check each against the code before you act. With `ari review --argus-verdicts` (or `review.argus.verdicts`) a reviewer may answer a lead in an optional `candidates` array of `{ id, verdict, rationale }`, where verdict is `confirmed`, `false_positive`, `deferred` or `uncertain`. Answer only a lead you checked against the code and reached a verdict on. A guess is worse than silence, because the answer is stored.",
    ],
    humanOnly([
      "With no review command or agent configured, `ari approve` on the review stage is the person's review.",
    ]),
  ),
  description:
    "Use when an ari task reaches its review stage, when asked to review a change, or when ari review or the review gate reports findings. Covers ari review, what each severity means, the review gate and the optional Argus candidates and answers.",
  name: "ariadne-review",
};
