# Review and verification

[Argus](../../pkg/argus/README.md) / Review and verification

## Start a review

Start a review with a compact overview. This saves the current evidence and a verdict template; it does not print the source or call the model API.

```sh
argus report create
argus report list
argus report list --queue findings
argus report list --queue context
argus report list --queue documentation
argus report show <review-id or evidence-id>
argus report export 1
argus report export | pbcopy
argus report export --html
```

In `argus -i`, Report includes `create` to create or refresh a snapshot; `argus report create` also works directly. Omitting the ID in a terminal opens a candidate picker for `show`. `report verify` without a file offers saved verdict templates (most recently modified first) and a manual file-path option; without a terminal it exits with a usage error. Interactive `run`, `report create` and `report verify` prompt for a Git base when change questions require one. Escape cancels the current action. Menus retain the previous selection, including after leaving and reopening a submenu, for the current session. Without a terminal, provide the required inputs explicitly.

The overview prints the snapshot path, verdict-file path, queue counts and copyable commands pinned to that snapshot. Retrieval commands accept `--snapshot <id>` and `--config <path>`, defaulting to the latest snapshot beside the selected config. They never rescan source or call the model API. Run `argus report create` again to capture source changes and imported verdicts; pass `--base <revision>` when change questions are configured.

`list` shows 50 candidates per page; use `--page N` and optionally `--json`. It reads only the snapshot's small candidate index, `.argus/reviews/<snapshot-id>.index.json`, so it does not check the integrity of the snapshot itself; `show` and `export` still do. Snapshots saved by earlier versions have no index, and `list` reports that instead of reading the whole snapshot. `argus report create` saves a snapshot that `list` can read: the same one with its index when nothing has changed since, otherwise a new one. It never adds an index to another snapshot, so a pinned earlier snapshot stays unlisted once the source, verdicts or questions have changed, while `show` and `export` still read it. The index is derived from the snapshot and rewritten whenever `report create` saves that snapshot, so it never needs to be edited or kept. `show` takes a review ID or an evidence ID. For a review ID it returns one check, its rubric, complete answer distribution, context metadata and evidence IDs as JSON. Candidates point to the same verdict file as the default `report create`, preserving any answers already filled in. Checks outside that queue supply an embedded single-check template to save separately. For an evidence ID it returns the exact saved path and source (`snapshotId`, `evidenceId`, `path`, `source`); an ID in neither namespace fails. Identical source fragments share an ID, so an agent can fetch them once and reuse them. Additional project files absent from the supplied context still require inspection and must be listed in the completed verdicts.

`export N` prints part N, one self-contained Markdown handoff with shared evidence deduplicated, and `export` without a number prints every part. With `--json` it prints `{ snapshotId, batches, parts: [{ number, text }] }`. Both forms accept `--queue` and `--include-verified`; part numbers are scoped to that selection. Batches aim for 120 KB, preserve whole checks, and allow a single oversized check to exceed that byte allowance. This is not an LLM token guarantee. Importing verdicts never changes membership in an existing snapshot. Fresh snapshots omit unchanged settled candidates; unresolved candidates remain available. Use an explicit snapshot ID when several review sessions share the same config.

Queues are advisory categories, not severity or certainty. Blocked checks go to `context`, as do checks whose expanded follow-up is still pending: they keep the initial `insufficient_context` answer as `initialEvaluation` and remain candidates until the follow-up runs. Questions may map answer choices using `reviewQueues`, for example `{"insufficient_context":"context","needs_explanation":"documentation"}`; unassigned choices use `findings`. Context-labelled answers are review candidates even when not flagged. Bundled questions supply this metadata, including existing unmodified presets. Custom questions can configure it through the question editor or `argus config question <group> <id> --file <patch.json>`. Setting `reviewQueues: {}` opts out of preset queue defaults. Queue changes do not invalidate model answers or settled verdicts.

`argus report create` is the only report command that inspects current source; it saves a snapshot and prints its candidate counts, skipped files and the `report list`, `report show`, `report export` and `report verify` commands pinned to that snapshot. The `report` group itself only shows command help. `--json` is only an output format: it saves the snapshot and verdict template like the text form and prints a compact index with `snapshotId`, `snapshotPath` and `verdictFile`. `--include-verified` also saves the template for settled candidates. No report command makes API requests.

Fetch one part with `argus report export N --snapshot <id>`: it reads the saved snapshot, so the numbers stay fixed until the next `report create`.

Retrieval commands only read state. They point to a verdict template only when `report create` has already saved one for that selection; otherwise use the embedded `verdictTemplate`.

HTML reports use **Needs review** for outstanding candidates, including context checks and uncertain verdicts. Settled findings remain available through **Flagged** and the other views. Question instructions and imported verdicts are visible even when a check has no model evaluation. HTML reports provide **Copy candidates for LLM**, **Copy filtered checks**, and a per-row **Copy for LLM** button. The copy panel supports multiple parts and selectable text if browser clipboard access is unavailable. A page shows the snapshot that it was made from; export again after a new `report create`.

HTML exports save `.argus/reviews/<snapshot-id>.report-verdicts.json` with entries for every selectable check, including matched and previously verified checks. Fill only entries selected for review; other entries can stay blank. This file is separate from the CLI's candidate-only template, so exporting either format preserves work in the other.

Each finding includes the exact target-specific instructions, criteria, complete answer distribution, selection reason, source and related evidence, context omissions, hashes and evaluation identity. Question definitions and context have shared dictionaries. JSON reports use `formatVersion: 2`. Review IDs also include the handoff protocol and reporting configuration, so changed evidence, questions or selection policy invalidate downstream verdicts without necessarily rerunning the model.

Creating a review snapshot automatically saves a complete, editable JSON file at `.argus/reviews/<snapshot-id>.verdicts.json`, with an entry for every candidate across all batches. Its path appears on stderr and in the handoff. The reviewer edits that file directly, filling in verdicts and rationales and listing additional evidence as project-relative paths. Re-exporting the same snapshot preserves the file, including any answers already filled in. `--include-verified` uses a separate `<snapshot-id>.all-verdicts.json` file.

Each handoff part also includes its own `verdictTemplate` for reviewers without filesystem access. Blank or omitted entries remain unreviewed. Reviewer model defaults to `unknown`; only replace it when the exact identity is available. The handoff does not authorise changes to project source. Import the completed file using the path printed during export:

```sh
argus report verify ".argus/reviews/<snapshot-id>.verdicts.json"
argus report create
argus report export --html
```

Use the same `--config` and `--base` as the original review where applicable. Verdicts distinguish `confirmed`, `false_positive`, `deferred` and `uncertain`. Import reports how many verdicts were saved and how many candidates remain, including uncertain reviews. Templates from batches with the same `snapshotId` can be combined by merging their verdicts arrays without duplicating IDs.

Every form of `report create` (`--json` and `--include-verified` included) saves the report and a file-hash manifest under `.argus/reviews/` beside the selected config. HTML copy buttons use the same saved snapshot. The manifest covers non-excluded project text files, including files outside the analysis include patterns; it skips symlinks, Git internals, binary files, files the current user cannot read and Argus state. A file is binary when its first 8 KiB contain a NUL byte. Other files are hashed in streamed chunks, so large files are never loaded whole. Import and `report create` hash verdict evidence the same way, so the file a version-1 verdict cites must lie inside the project, be readable by the current user, not be a symlink itself and not be binary. The manifest's other rules do not apply to it: the verdict may cite an excluded file, Git internals, Argus state or a file below a symlinked directory inside the project. Version-2 verdicts take their hashes from the manifest and can cite only the files in it. Snapshots saved by earlier versions treated a NUL byte anywhere as binary; a text file with a NUL byte after its first 8 KiB is now included, which changes the snapshot identity of such a project. Only hashes are retained for additional files, not their contents. New snapshots are single-line JSON, store shared source fragments once and keep each check's unresolved expressions and notes only with its context; earlier snapshots remain readable.

On import, Argus supplies additional evidence hashes from that export snapshot and checks the current files against them. It never certifies additional evidence by hashing it for the first time during import. Changed files, files added after export and files absent from the snapshot require a fresh export and review. All supplied verdicts are validated before writes begin; duplicate or unknown IDs, invalid verdicts, missing rationales, stale evidence and paths outside the project are rejected. This still depends on the reviewer declaring every additional file it used. Deleting or changing that evidence invalidates its saved verdict. Existing version-1 verdict JSON with explicit hashes remains accepted; new templates use version 2 and resolve to the same stored verdict format.

Settled verdicts remain visible in reports, while the default LLM export omits them to avoid repeated investigation. Uncertain findings remain candidates. `argus report create --include-verified` followed by `argus report export --include-verified` revisits settled findings, including when you change your external reviewer model or custom prompt. Argus's own handoff protocol changes invalidate its review IDs; it cannot detect changes to an external prompt that has not been supplied to it. The JSON verification summary reports downstream acceptance as `(confirmed + deferred) / settled`; uncertain and stale verdicts are excluded. This measures reviewer acceptance, not correctness. Verification records live in `.argus/verifications/` and do not alter model answers or the project source.

## Standalone HTML reports

Run `argus report export --html` to save a timestamped HTML report of the latest snapshot in `.argus/reports/`. With `--config`, the reports folder lives beside that configuration file. Pass a path (`argus report export --html path/to/report.html`) to choose the file; run `argus report create` first to refresh the snapshot. The viewer holds every check, so `--html` takes neither `--queue` nor `--include-verified`. Paths are relative to the current directory. Missing parent directories are created automatically; existing files are never overwritten. Reports embed project source, so they are written readable only by their owner (`0600`, with a new reports folder at `0700`). The command prints the saved report's absolute path on stdout and the path of the verdict template for every check on stderr, or `{ "path": ..., "verdictFile": ... }` with `--json`.

The HTML report embeds its data, JavaScript and styles in one portable file. Open it locally with JavaScript enabled; no server, CDN, network connection or API key is needed. Category tabs organise checks by question. Search and combine filters for status, target type, result and minimum confidence. Click column headers to sort, summary cards to filter, and a row's detail button to inspect its probability distribution and evaluation metadata. Each expanded row retains review context, answer probabilities and evaluation metadata, and adds a syntax-highlighted source viewer. Select the exact primary source, a supporting file, or the full review context as JSON; change reviews also expose before, after and diff views. Translations retain their complete gettext entries and parallel catalogues. Pending and blocked rows explicitly label their source as not evaluated. The source is embedded in JSON and HTML snapshots, deduplicated when questions share context. Generating a report makes no model requests.

The page is plain JavaScript and CSS. It highlights sources with Prism, which is part of the file, for GDScript, Godot resource/scene files, gettext, JavaScript/TypeScript (including JSX/TSX), HTML/XML, CSS, JSON, YAML, TOML/INI, Python, PHP, Ruby, Rust, Go, Java, Kotlin, Swift, C/C++/C#, shell, SQL, Markdown and diff. Blood and unknown formats appear as plain text. Highlighting runs only for the selected source in an expanded row and needs no CDN or network connection. Source text is put into the page as text and never interpreted as HTML.

Results are paginated, with flagged checks first by default. Pending and blocked checks remain distinct from evaluated findings. Reports include project paths and cached judgements, so share them with the same care as other project artefacts.

## SARIF reports

Run `argus report export --sarif` to save the candidates of the latest snapshot as a SARIF 2.1.0 file for GitHub code scanning and other CI systems. It follows the path rules of `--html`: without a path it writes `.argus/reports/<timestamp>.sarif` (beside the configuration with `--config`), missing parent directories are created, existing files are never overwritten, and the file is readable only by its owner (`0600`, with a new reports folder at `0700`). Paths are relative to the current directory. `--sarif` cannot be combined with `--html`. `--queue` and `--include-verified` select candidates as in the text export. With `--json` the command prints `{ "path": ... }`.

Each file holds one SARIF run. `tool.driver` names Argus, its version and the [Argus README](https://github.com/r5n-labs/clis/blob/develop/pkg/argus/README.md) as `informationUri`. Each question with a result gets one rule, with the id `<group>/<question-id>`, the question instructions as `shortDescription`, and its criteria and other question fields as `help`. Each candidate gets one result with its rule id and index, a message with the target, the question and the answer with its confidence (or the status of a pending or blocked check), and a location whose URI is relative to the `root` of the configuration (`/` separators, percent-encoded), `uriBaseId` `%SRCROOT%`, and a region whose `startLine` and `endLine` count from 1. `partialFingerprints.reviewId` carries the review id so a system can match a result between runs. The file never contains project source text.

The level is chosen from the review queue, because Argus questions have no severity of their own: `findings` is `error`, `documentation` is `warning`, and `context` is `note`. An answer that its question assigns to no queue counts as `findings`, as in `argus report list`. Settled candidates are omitted unless `--include-verified` is given; a false positive then carries a suppression with kind `external` and status `accepted`.

GitHub reads the paths from the root of the repository, so the `root` of the configuration has to be that directory.

In GitHub Actions, upload the file with `github/codeql-action/upload-sarif`. The job needs `security-events: write`, in a private repository also `actions: read`, and `argus run` the credentials of the [model](models.md). An exported file holds only answers that are saved, so run the questions first:

```yaml
permissions:
  actions: read
  contents: read
  security-events: write
steps:
  - uses: actions/checkout@v4
    with:
      fetch-depth: 0
  - run: npm ci
  - run: npx argus run --base origin/main
    env:
      TYPESAFE_API_KEY: ${{ secrets.TYPESAFE_API_KEY }}
  - run: npx argus report create --base origin/main
  - run: npx argus report export --sarif results.sarif
  - uses: github/codeql-action/upload-sarif@v3
    with:
      sarif_file: results.sarif
```
