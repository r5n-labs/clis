# Using Argus from Ariadne

[Argus](../README.md) / Using Argus from Ariadne

[Ariadne](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/README.md) can show what Argus flagged in the files of a change to the agent that reviews it. The two tools share no code: Ariadne starts the `argus` command, reads its `--json` index and puts the flagged answers in the review prompt as leads. A lead is a candidate, not a finding. The reviewer still answers with its own verdict, and a review that Argus did not help is exactly the review that Ariadne gave before.

## Set it up

Keep the Argus state outside the repository, or git-ignored, because a review compares the working tree before and after Argus runs and stops when they differ.

```sh
argus init --root . --config ../review-argus/config.json
```

Then name that config in `.ari/config.json`, and trust the configuration with `ari trust` (`review.argus` is part of what the record pins):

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
| `cached` (default) | `argus check --config <config> --base <base> --json` | None | The base set (`PATH`, `HOME`, locale, terminal and `XDG_*` variables) and `TYPESAFE_API_URL` |
| `run` | `argus run --config <config> --base <base> --limit <limit> --only <changed files> --json` | Up to `limit`, for the changed files that have no answer yet | The same, plus `TYPESAFE_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_AUTH_TOKEN` when set |

`cached` mode only reads answers that you have already saved with `argus run`, so a file that has no answer counts as pending and gives no lead. Argus's cache identity includes the [custom TypeSafe URL](models.md#custom-typesafe-endpoint), which is why `cached` mode passes `TYPESAFE_API_URL` on: without it, answers that came from a custom endpoint would look stale. `run` mode sends the source and context of the changed files to the model endpoint, and `ari review` says so before it starts.

`--only` is the reason `run` mode stays cheap: without it, `--limit` is spent in plan order on files that the change never touched. It filters after Argus has computed the identities, so answers saved this way serve a later full `argus run` unchanged (see [Running and caching](execution.md)).

## When Argus cannot answer

A missing `argus` command, a failure, output that is not its JSON index, an index for another project or a timeout makes Ariadne continue without the section and report a warning. `ari review --argus` makes the same condition an error. A change to the working tree while Argus runs, or Argus state inside the repository that git does not ignore, stops the review in either case, because the review's fail-closed comparison would no longer mean anything.

## What is not wired up

`argus verify --import` takes a verdict per candidate. An Ariadne review answers with findings that have a file and a line, and nothing that maps onto a candidate, so importing would guess. A guessed `confirmed` or `false_positive` would settle a question that nobody checked. Until the review output has a place for per-candidate answers, import verdicts yourself through [the review workflow](review.md).
