# Using Argus from Ariadne

[Argus](../README.md) / Using Argus from Ariadne

[Ariadne](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/README.md) can show what Argus flagged in the files of a change to the agent that reviews it. The two tools share no code: Ariadne starts the `argus` command, reads its `--json` index and puts the flagged answers in the review prompt as leads. A lead is a candidate, not a finding. The reviewer still answers with its own verdict, and a review that Argus did not help is exactly the review that Ariadne gave before. When you opt in, the reviewer can also answer individual candidates, and Ariadne [imports those explicit answers](#send-the-reviewers-answers-back).

## Set it up

Keep the Argus state outside the repository, or git-ignored, because a review compares the working tree before and after Argus runs and stops when they differ.

```sh
argus init --root . --config ../review-argus/config.json
```

Then name that config in `.ari/config.json`, and trust the configuration with `ari approve --config` (`review.argus` is part of what the record pins):

```json
{
  "review": {
    "agent": "codex",
    "argus": { "config": "../review-argus/config.json", "mode": "cached", "maxBytes": 6000 }
  }
}
```

`ari review` and the `review` gate then add a section headed "Candidates from a decision model (not verified defects)". It holds the flagged answers for the changed files: file and line, target, question, answer and confidence, the most confident first, cut to `maxBytes` with a count of what was left out. [The Ariadne reference](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/docs/reference.md#argus-candidates-as-evidence) lists every key and flag.

## Cached and run mode

| Mode | Command that Ariadne starts | Model requests | Environment that Argus gets |
| --- | --- | --- | --- |
| `cached` (default) | `argus run --dry-run --config <config> --base <base> --json` | None | The base set (`PATH`, `HOME`, locale, terminal and `XDG_*` variables) and the URL variables `TYPESAFE_API_URL`, `CLEF_API_URL` and `CLEF_FLASH_API_URL` |
| `run` | `argus run --config <config> --base <base> --limit <limit> --only <changed files> --json` | Up to `limit`, for the changed files that have no answer yet | The same, plus `TYPESAFE_API_KEY`, `CLEF_API_KEY`, `CLEF_FLASH_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_AUTH_TOKEN` when set |

`cached` mode only reads answers that you have already saved with `argus run`, so a file that has no answer counts as pending and gives no lead. Argus's cache identity includes the [custom TypeSafe URL](../../packages/argus/docs/models.md#custom-typesafe-endpoint) and the [self-hosted Clef URL](../../packages/argus/docs/models.md#self-hosted-clef-endpoint), which is why every step passes the URL variables on: without them, answers that came from a custom endpoint would look stale. The keys (`TYPESAFE_API_KEY`, `CLEF_API_KEY`, `CLEF_FLASH_API_KEY`) and the Cloudflare credentials reach only `argus run`. `run` mode sends the source and context of the changed files to the model endpoint, and `ari review` says so before it starts.

`--only` is the reason `run` mode stays cheap: without it, `--limit` is spent in plan order on files that the change never touched. It filters after Argus has computed the identities, so answers saved this way serve a later full `argus run` unchanged (see [Running and caching](../../packages/argus/docs/execution.md)).

## When Argus cannot answer

A missing `argus` command, a failure, output that is not its JSON index, an index for another project or a timeout makes Ariadne continue without the section and report a warning. `ari review --argus` makes the same condition an error. A changed file that Argus lists under `skipped`, because its grammar cannot parse it, gives no leads; Ariadne adds the warning `argus could not parse <path> and gave no leads for it` and keeps the verdict as it is, also with `--argus`. A change to the working tree while Argus runs, or Argus state inside the repository that git does not ignore, stops the review in either case, because the review's fail-closed comparison would no longer mean anything.

## Send the reviewer's answers back

What a reviewer concludes about a candidate is thrown away unless you opt in. Set `"verdicts": true` under `review.argus`, or pass `ari review --argus-verdicts` for one run (`--no-argus-verdicts` turns a configured key off). The earlier decision stands that nobody guesses: a guessed `confirmed` or `false_positive` would settle a question that nobody checked, so Ariadne imports only what the reviewer states for a named candidate.

1. Ariadne asks Argus for a review snapshot of the changed files, `argus report create --config <config> --base <base> --only <changed files> --json`, instead of `argus run --dry-run` (in `run` mode, after `argus run`). Argus saves the snapshot and its [verdict template](../../packages/argus/docs/review.md) beside its config, so outside the repository, and prints the review ID of every candidate. Ariadne reads those IDs from Argus and never derives one. A candidate with a settled verdict is not in the template, so it is left out of the prompt.
2. Each candidate in the prompt section has the first characters of its review ID in square brackets, and the section asks for an optional `"candidates": [{ "id": "…", "verdict": "confirmed|false_positive|deferred|uncertain", "rationale": "…" }]` in the same JSON object. The reviewer answers only the leads that it checked.
3. After a review that ran cleanly, Ariadne drops every entry that is malformed, names an ID that is not in the prompt, or repeats an ID, and warns about each. It fills a version 2 verdict template with the rest (every other candidate stays blank and unreviewed), writes it to a temporary file outside the repository and runs `argus report verify <file> --config <config> --base <base> --json`. The reviewer model in the file is the review agent's model, or Argus's default `unknown` when it has none; Ariadne invents no identity.

The array cannot change the review: the verdict, the findings and the exit status are what they would be without it. Argus's own checks stay authoritative, so a rejected import is a warning and nothing else. The answers cite no additional evidence files, so each verdict is tied to the candidate's own snapshot and to nothing the reviewer read besides it; open the candidate in [the review workflow](../../packages/argus/docs/review.md) when a verdict needs more.

| Step | Command | Model requests | Environment that Argus gets |
| --- | --- | --- | --- |
| Snapshot | `argus report create --config <config> --base <base> --only <changed files> --json` | None | The base set and `TYPESAFE_API_URL`, `CLEF_API_URL` and `CLEF_FLASH_API_URL` |
| Import | `argus report verify <file> --config <config> --base <base> --json` | None | The same |

Nothing new leaves the machine: neither command makes a model request, and neither gets a credential, even in `run` mode (only `argus run` does). Creating a snapshot hashes the project's text files, so it takes longer than `argus run --dry-run`, and a snapshot of the changed files only becomes the latest one beside that config: pass `--snapshot <id>` to the report commands, or use a separate config for reviews that Ariadne runs. The trust record pins both commands, and an untrusted configuration starts neither. [The Ariadne reference](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/docs/reference.md#answers-about-candidates) has the output and the failure cases.
