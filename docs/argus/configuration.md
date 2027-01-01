# Configuration and questions

[Argus](../../pkg/argus/README.md) / Configuration and questions

## Built-in checks

A preset is a question, or a set of questions, that comes with Argus:

| Preset | Group | Asks whether |
| --- | --- | --- |
| `naming` | `methods` | the name of a method fits what it does |
| `comment-contradictions` | `methods` | a comment claims something that the code contradicts |
| `contract-explanations` | `methods` | a precondition or an exception that is not obvious lacks an explanation |
| `architecture` | `classes` | a class holds behaviour that another component is responsible for |
| `test-meaningfulness` | `tests` | a plausible regression would fail the test |
| `test-promises` | `tests` | a test verifies what its name and documentation promise |
| `translations` | `translations` | a translation keeps the meaning, the placeholders and the terms of its source |
| `changes` | `changes` | a change since `--base` brings a regression |
| `blood` | `methods`, `classes`, `tests` | the [eleven questions about Blood code](#blood-questions), each of which is a preset of its own as well |
| `all` | all of these | the first eight, and the questions about Blood when the project has Blood code |

`argus init` starts with `naming`; `argus init --preset all` takes all. With either, `init` also adds the [questions about Blood](#blood-questions) when a review of the project covers a `.blood` file. The first eight ask about every language and format that has targets in their group, Blood included.

When change questions are configured, pass `--base HEAD` (or another Git revision) to `run`, `run --dry-run` and `report create`. Changes include staged, unstaged, deleted and untracked selected files relative to that revision.

Tooltip accuracy is deliberately absent: finding an effect from arbitrary descriptive text is not reliably deterministic. No manual text-to-code mapping is required by any built-in check.

## Configuration commands

Run `argus config` in a terminal for an interactive menu to add presets, create, edit and remove questions and edit project settings. Without a terminal, or with `--json`, `argus config` prints the effective configuration as JSON, including defaults, and changes nothing. Changes update the existing `.argus/config.json`; there is no need to initialise another configuration. Escape cancels the current operation without saving its draft. Earlier completed operations remain saved.

Direct commands are also available:

```sh
argus config --json
argus config preset comment-contradictions architecture
argus config preset all
argus config question methods --file question.json
argus config question methods naming-accuracy --file naming-patch.json
argus config question methods naming-accuracy --remove
argus config set maxQuestions 16
argus config set keepRunReports 50
argus config set keepRequestPayloads true
argus config set include '["**/*.gd", "**/*.po"]'
argus config set exclude '["addons/**", ".godot/**", ".argus/**"]'
```

`argus config preset <names...>` adds the [presets](#built-in-checks) that it names. `argus config preset` without names opens a picker in a terminal and is a usage error without one. Identical presets are skipped. Unmodified earlier naming, comment, architecture and translation rubrics are upgraded when loading a config, without rewriting the file; `argus config --json` displays the effective questions. Shared architecture and translation rubrics are framework-, format- and locale-independent; registered integrations supply specialised evidence. Custom instructions, criteria and context choices are preserved. Upgraded rubrics invalidate their old answers. The questions about comments cover methods without a comment as well; straightforward code does not need one. A preset that conflicts with a customised question stops the entire addition without changing the file; only `all` passes over a question about Blood that you changed. Adding `changes` or `all` requires `--base <revision>` on subsequent review commands.

`argus config question <group>` adds a question and `argus config question <group> <id>` edits one. In a terminal, without `--file`, they open guided prompts for instructions, answer choices, code context, extra context files, target filters, the comments-only filter, flagged answers and confidence thresholds; without a terminal they need `--file`:

```sh
argus config question methods --file question.json
argus config question methods naming-accuracy --file naming-patch.json
argus config question methods naming-accuracy --remove
```

An add file contains a complete question, as shown below. An edit file contains only the fields to change, for example `{"minConfidence": 0.8}`. Supplied arrays and objects replace those fields in full; other fields are retained. Set `"minConcernProbability": null` in an edit patch to disable that optional threshold; omission leaves it unchanged. Interactive edits save the complete draft, including removed optional fields. Editing `id` renames the question. `argus config question <group> <id> --remove` removes it immediately; removing through the menu asks for confirmation. Cached answers are retained. `--remove` needs an ID and cannot be combined with `--file`.

Settings are `root`, `model`, `include`, `exclude`, `maxQuestions`, `maxRequestBytes`, `keepRunReports` and `keepRequestPayloads`. `keepRunReports` (an integer from 1 to 1000, default 20) is how many [run reports](execution.md#cache-semantics) to keep. `keepRequestPayloads` (`true` or `false`, default `false`) keeps each request's full payload and raw response in its receipt after the answers are saved; both contain source code. File filters take JSON arrays in direct commands; the menu provides an entry editor. `root` is relative to the configuration file and must name an existing directory. `argus config set` needs both the key and the value; the menu prompts for them instead. Supply `--config <path>` after the subcommand and its arguments to edit an external configuration, for example `argus config preset comment-contradictions --config /path/to/config.json`. The menu also supports `argus config --config /path/to/config.json`.

Each change is validated and saved atomically. The editor refuses to overwrite a file changed since it was opened. Configuration commands do not contact the model API or delete cached answers; the [cache identity rules](execution.md#cache-semantics) determine which checks become pending. Run `argus run --dry-run` after editing to preview the work.

## Custom questions

Add a choice question to a group in `questions`; Argus itself needs no change:

```json
{
  "version": 1,
  "root": "../game",
  "questions": {
    "methods": [
      {
        "id": "unexpected-mutation",
        "type": "choice",
        "context": "class",
        "instructions": "Does this method mutate state despite a name that promises a read-only query?",
        "criteria": {
          "consistent": "The name and state changes agree.",
          "unexpected": "A query-like name conceals a material state change.",
          "insufficient_context": "The supplied implementation does not establish the side effects."
        },
        "flag": ["unexpected"],
        "minConfidence": 0.7
      }
    ]
  }
}
```

Groups are `methods`, `classes`, `files`, `tests`, `resources`, `translations` and `changes`. Empty groups cost nothing. IDs must be unique within a group. `include` filters a question by project-relative globs; `hasComments` restricts it to targets with comments. `flag` and `minConfidence` control reporting, not evaluation. Questions use the **choice** primitive supported by the [configured model](models.md). Results are classifications and probabilities; Argus does not invent explanations or suggested fixes.

## Focused presets and uncertainty

`all` uses independent `test-meaningfulness`, `test-promises`, `comment-contradictions` and `contract-explanations` checks. Configurations from earlier versions may still hold the broad `test-quality` and `comment-accuracy` questions. Replace them by hand:

```sh
argus config question methods comment-accuracy --remove
argus config question tests test-quality --remove
argus config preset comment-contradictions contract-explanations test-meaningfulness test-promises
argus run --dry-run
```

Removing a question retains its old cache entries. New questions require new evaluations; this is intentional, because an answer to a broad question cannot be relabelled as answers to independent questions. Checks with identical context are still batched.

Each question optionally accepts `minConcernProbability`: a threshold on the sum of probabilities for its `flag` choices. This can select ambiguous candidates even when the highest-probability answer is benign. It supplements the existing winning-label/minimum-confidence rule and is disabled by default; no threshold is claimed to be calibrated. Edit it through the question editor or a JSON patch. Reporting changes reuse model answers. The report shows both the original answer and why it was selected.

## Blood questions

```sh
argus config preset blood
argus config preset blood-hidden-failure blood-trap-on-input
```

There are eleven questions about [Blood](source-and-context.md#blood) code. `argus init` and `argus config preset all` add them when a review covers Blood code: at least one `.blood` file that `include` names and `exclude` does not, so a `.blood` file in `node_modules` does not count. They say so in one line. When they cannot look, because a directory cannot be read, they say that and leave the questions out.

To take one out again, name its group and its name:

```sh
argus config question methods blood-repeated-work --remove
```

A configuration that you already have gets none of them by itself. When it reviews Blood code and has not one of the eleven, `argus run --dry-run` ends with a line that names `argus config preset blood`, which adds them all. The JSON document of `--dry-run` does not have that line. Each question can also be added alone by its name. All of them have `include: ["**/*.blood"]`. They ask only for what needs judgement: each names what `blood check` and `blood lint` 0.0.25 decide and tells the model not to report it. So run those two first.

| Question | Group | Asks whether |
| --- | --- | --- |
| `blood-hidden-failure` | `methods` | `??`, `.ok()`, `try` or a `catch` arm makes "could not be found out" look like "there is none" |
| `blood-swallowed-variant` | `methods` | a default arm gives an answer that is wrong for a variant added later |
| `blood-trap-on-input` | `methods` | an outside value reaches an index, a slice, a division or checked arithmetic without a check |
| `blood-closure-services` | `methods` | a closure is expected to use the layer that the called helper provides, although it keeps the services of where it was written |
| `blood-cleanup-on-failure` | `methods` | a failure leaves a temporary file, a lock file, a terminal mode or a process behind |
| `blood-error-context` | `methods` | a failure names the operation and the input, and keeps the cause |
| `blood-ownership-verbs` | `methods` | the name promises the borrowing, copying, consuming or changing that the function does |
| `blood-repeated-work` | `methods` | a call inside a loop repeats work whose result does not change |
| `blood-illegal-states` | `classes` | a type allows sentinels, excluding flags or parallel lists |
| `blood-effect-boundary` | `classes` | a service is small, a layer keeps its contract, and a type leaves effects to its callers |
| `blood-test-isolation` | `tests` | a test can reach the real home, environment, clock, network or a fixed path |

Checks of one target go out together, so all eight questions about a function are one request. Functions in test files are asked about as well; to leave them out, set `include` of those questions to `["**/!(*_tests).blood"]`. A preset whose questions no pattern of `include` can reach is saved with a note.

See [source and context](source-and-context.md) for evidence selection and request limits.

## JavaScript

New configurations include `**/*.js`, `**/*.mjs`, `**/*.cjs` and `**/*.jsx` in `include`, and so does a configuration without an `include`; an existing explicit `include` is kept as it is. When a project has JavaScript that its `include` leaves out, `argus run --dry-run` ends with a line that names the four patterns and says to add them to `include`. The JSON document of `--dry-run` does not have that line. `argus config set` replaces the whole list, so name the patterns that you have as well, for example:

```sh
argus config set include '["**/*.ts", "**/*.js", "**/*.mjs", "**/*.cjs", "**/*.jsx"]'
argus run --dry-run
```

**Leave out what a tool has built.** Argus does not read `.gitignore`, and each function of a bundle or a minified file is a check that costs a request. `exclude` holds `node_modules` and `dist` by default; add the other directories of your project, and the patterns of the JavaScript that you do not want reviewed, which also ends the line of `--dry-run`:

```sh
argus config set exclude '["**/.git/**", "**/.argus/**", "**/node_modules/**", "**/dist/**", "**/build/**", "**/coverage/**", "**/*.min.js"]'
```
