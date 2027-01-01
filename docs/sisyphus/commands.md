# Command reference

[Sisyphus](../../pkg/sisyphus/README.md) / Command reference

Sisyphus has six commands. `check`, `version`, `stone` and `roll` are the everyday ones; `init` sets up the config and the CI workflows, and `completions` prints a static shell completion script for bash, zsh or fish. Run `sis` or `sis --help` for up to three suggestions of what to run next, read from the files in the current directory (see [Suggestions](#suggestions)). Upgrading from 0.15? See [Migrating from 0.15](#migrating-from-015).

## Behaviour shared by every command

- **Options** are written in kebab-case (`--dry-run`, `--from-commits`, `--create-release`); the camelCase spellings (`--dryRun`) are accepted too. The options of a command go after its name, and none may be given twice.
- **Turning off a setting.** The options that stand for a config setting have a `--no-` form, which overrides a setting that is on: `--no-changelog`, `--no-create-release`, `--no-npm`, `--no-push` and `--no-tags` of `roll` and `init`, and `--no-root-changelog` and `--no-single` of `init`. A flag takes no value, so `--npm=false` is refused.
- **Parsing is strict.** An unknown option or a missing option value stops the command before it touches anything.
- **`-j, --json` is global.** Every command accepts it and writes exactly one JSON document to stdout; progress and warnings go to stderr. A failure writes `{"error": {"_tag", "message", "hint", "exitCode", "causes"}}` instead; only `roll` puts most of its failures into its [release report](#release-report). `--json` never prompts: a command that would need an answer fails instead (see the exit codes below).
- **Help.** `sis <command> --help`, or `sis help <command>`, lists the arguments, options and examples of a command. With `--json` it is one document that describes them. `sis --version --json` prints `{"name", "bin", "version"}`.
- **Menu.** `sis -i` lists the commands and runs the ones you choose, one after another. It needs a terminal and takes no command and no `--json`.
- **Exit codes:** `0` success (including a cancelled prompt), `1` failure, `2` usage error: an unknown option, a missing or invalid option value, options that cannot be combined, a prompt that cannot be shown because stdin, stdout or stderr is not a terminal or `--json` is set, `roll` run without `--yes` where it cannot ask for consent, `version` with a message but without a package selection (`--major`, `--minor`, `--patch`, or `--bump` with `--all`) outside a terminal, or a [retired command](#migrating-from-015). A signal at a question exits with 128 plus its number. State conflicts, such as an existing config or existing workflow files, and selections that name unknown, ignored or filtered-out packages exit `1`. `version` without a message outside a terminal exits `1` too.
- **Prompts need a terminal on stdin, stdout and stderr**; they are drawn on stderr. With one of them closed or redirected, a command that needs an answer fails at once.
- **A broken config fails fast.** Malformed JSON or a wrongly typed key in `.sisyphus/config.json` stops every command that reads the config with the file path and the offending key; `roll --abort` does not read it. `init --ci` reads the `provider` setting, so a broken config stops it too. `stone` refuses to run before `sis init`; the other commands use the defaults when there is no config. Unknown keys and the four keys that have no effect since 0.18 are allowed and warn on stderr (see [Configuration](configuration.md#configuration)).

## Suggestions

Bare `sis`, `sis --help` and `sis --help --json` (as `suggestions: [{ command, reason }]`) show at most three next steps. They are read from local files only, so help never runs Git or reaches the network, and the same files always give the same output. In order of priority:

| State | Suggestion |
| --- | --- |
| `.sisyphus/config.json` does not parse or match the schema | `sis check` |
| An interrupted release is recorded under the Git directory (also in a linked worktree) | `sis roll --resume`, then `sis roll --abort` |
| No `.git` in this directory or above | `git init` |
| No config here, but a parent directory inside the repository has one | `cd <project root>` |
| No config here | `sis init`, or `sis init --single` when the `package.json` here has no `workspaces` and no `pnpm-workspace.yaml` lists packages |
| Pending stones | `sis check`, then `sis roll --dry-run` |
| No stones and no release baseline | `sis init` (records HEAD as the baseline for `version --from-commits`) |
| No stones and a recorded baseline | `sis version`, then `sis version --from-commits --dry-run` |
| No generated workflow and no workflow that runs `sis` | `sis init --ci all --dry-run` |
| The generated workflows pin another Sisyphus version | `sis init --ci <selection> --yes`, with the workflows already installed |

A row whose files cannot be read is left out; the other rows still apply.

## `sisyphus version`

Create a stone. Interactive when run without positionals; non-interactive with a message and package lists:

```bash
# Interactive
sisyphus version

# Apply one bump to every filtered package without prompts
sisyphus version --bump minor --all --filter @org/core --message "feat: update core" --yes

# Assign packages to bump groups without prompts
sisyphus version --minor @org/core,@org/api --patch @org/utils --message "feat: update workspace" --yes

# Generate stones from conventional commits
sisyphus version --from-commits --filter @org/core --dry-run

# Create a tagged prerelease stone
sisyphus version --bump patch --all --filter @org/core --message "fix: beta repair" --tag beta --yes
```

**Options:**

- `-a, --all` — Select every filtered package (requires `--bump`)
- `-b, --bump` — Apply `major`, `minor`, or `patch` to every filtered package; needs `--all` or `--yes`
- `-d, --dry-run` — Preview without writing stones
- `-f, --filter` — Constrain interactive choices, explicit package lists, or commit analysis to the packages whose name contains the text
- `--from-commits` — Generate stones from conventional commits instead of manual selections
- `-M, --major` — Comma-separated packages receiving a major bump
- `--message` — Stone message; required for non-interactive manual selection
- `-m, --minor` — Comma-separated packages receiving a minor bump
- `-p, --patch` — Comma-separated packages receiving a patch bump
- `-t, --tag` — Prerelease tag (alpha, beta, rc, etc.): a letter, then letters or digits; a version on a channel called `latest` cannot be published to npm
- `-y, --yes` — Skip the confirmation that a terminal gets; without one `version` never asks
- `--from-pr`, `--url`, `--packages` — Create the stone from a pull or merge request (see [below](#from-a-pull-request))

With `--json`, `version` prints `{"dryRun", "stones"}`, where `stones` lists the stones it created (or would create).

Conflicting options and invalid values exit 2 before anything is written: `--from-commits` with `--bump`, `--all`, a package list or a message; a message given both positionally and with `--message`; an empty `--bump`, `--filter`, `--tag` or message; a `--tag` that is not a prerelease identifier; `--bump` with `--major`, `--minor` or `--patch`; outside a terminal, a message without `--major`, `--minor`, `--patch` or `--bump`. A selection that names unknown, ignored or filtered-out packages exits 1.

Packages that depend on the bumped ones are picked up automatically and get a dependency (patch-level) bump.

A bump that Sisyphus derives from a breaking commit or pull request gives a package below 1.0.0 a minor bump instead of a major one, so a 0.x package never reaches 1.0.0 without a person choosing it. This is decided per package from its current major version, prereleases included, and applies to `version --from-commits`, `roll --pr` and the derived bumps of `version --from-pr`. It never applies to a bump that a person states with `--major`, `--minor`, `--patch`, `--bump`, the menu or a stone file. The change still appears under `Breaking changes` in changelogs and the release pull request. For each package it lowers, Sisyphus prints a line on stderr naming a command such as `sis version --major <package> --message "release 1.0.0"` to release 1.0.0 deliberately. Set `commits.breakingBelowOne` to `"major"` to release 1.0.0 instead (see [Configuration](configuration.md#configuration)).

The message and an optional description can also be given as positional arguments: `sis version "feat: add a parser" "Longer notes" --minor @org/core`. With a positional argument `version` asks no question.

`--from-commits` reads the conventional commits since the baseline, `lastStone` in the config, which `init` and every release record. Commits that a pending stone already covers and those that [`commits.skip`](configuration.md#configuration) names are left out.

A shallow clone can be too short for `--from-commits`, and for `roll --pr`, which reads the same commits. Both then exit 1; `git fetch --unshallow` fetches what is missing:

- When the baseline is not in the clone, the message is `Failed to read commits since <baseline>`, with the hint to fetch the missing commit or correct the baseline.
- When the baseline is there, but a commit since it is no newer than one where the history of the clone ends, the message is `The history of this shallow clone is too short to read <baseline>..HEAD`, with the hint `Run: git fetch --unshallow`. Git could count commits from before the baseline there, or every file of the repository as changed. The check goes by the dates of the commits, so now and then it refuses a clone that is deep enough.

### From a pull request

`version --from-pr --url <url>` creates a stone from a pull or merge request (GitHub through an authenticated `gh`, GitLab through `curl`; see [Credentials](configuration.md#credentials)). Without `--url` it takes the request of the current branch. GitHub Enterprise, self-managed GitLab and SSH host aliases need the [`provider` setting](configuration.md#self-hosted-providers); the URL must be on the repository's own host. It reads the title, body, labels, commits and changed files. The bump comes from `--bump`, from labels via `pr.labelMapping` or from the title; a derived breaking bump gives a package below 1.0.0 a minor bump unless `commits.breakingBelowOne` is `"major"`, while `--bump major` stays a major bump. It never prompts, and a bump it cannot determine exits 1 with a hint to add a mapped label or pass `--bump major|minor|patch`. The affected packages come from the changed files, or from `--packages` (comma-separated), and the message from the title or `--message`. PRs matching `pr.skip` (labels, authors, title patterns) are skipped before their commits and files are read.

`--from-pr` accepts `--url`, `--bump`, `--message`, `--packages`, `--dry-run` and `--yes`. Combined with `--all`, `--major`, `--minor`, `--patch`, `--filter`, `--tag`, `--from-commits` or a positional message or description it exits 2 before any provider call, as do `--url` and `--packages` without `--from-pr`.

Provider file analysis preserves both sides of renames. It stops before writing a stone when it cannot establish a complete file list, including GitHub's [3,000-file response limit](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests-files) and [GitLab overflow responses](https://docs.gitlab.com/api/merge_requests/#retrieve-merge-request-changes).

The commits of an open request, and of one merged with a merge commit, are read from your clone. When a shallow clone is too short for them, by the same rule as for [`--from-commits`](#sisyphus-version), the command exits 1 with the hint `Run: git fetch --unshallow` and writes no stone. The message is `Failed to read the commits merged by <commit>`, or `The history of this shallow clone is too short to read <base>..<head>` for an open request. When the clone ends at the merge commit itself or does not hold it, as at a depth of 1, nothing is refused: the packages come from the provider's list of changed files, and one commit stands for all. When the clone does not hold both branches of an open request, the message is `Commits between <base> and <head> are not available locally`, with the `git fetch` that brings them in. The workflows of [`init --ci`](#ci-workflows) fetch the whole history; a job of your own on GitHub needs `fetch-depth: 0` in its `actions/checkout` step.

A merged PR that changes only root files, or files outside any workspace package, is skipped with exit 0 instead of failing; with `--packages` it still fails, because the requested packages are not affected.

With `--json`, `version --from-pr` prints `{"status", "pr", "reason", "stoneId", "stone"}`. `status` is `created`, `skipped` (with `reason.code` `skip-label`, `skip-author`, `skip-title`, `ignored-only` or `no-affected-packages`), `dry-run` or `declined`. The generated CI workflows read `status` instead of searching the human output, and fail the job when the command fails.

```bash
sisyphus version --from-pr --url https://github.com/org/repo/pull/123 --yes
sisyphus version --from-pr --url https://github.com/org/repo/pull/123 --bump minor --yes --json
```

## `sisyphus check`

Show the root package, workspace packages, and pending stones with the versions they will produce, then the combined release that `roll` would make from all pending stones together. `--json` for machine-readable output (used in CI).

The `release` section (`{"releasable", "errors", "packages"}` in JSON) merges every pending stone the way `roll` does, so stones that cannot be released together, such as an untagged stone and a `beta` stone, are reported before the release fails. `check` exits 1 when `release.errors` is not empty or a pending stone is `invalid`; the document is still written to stdout. With no pending stones it exits 0. The JSON document always carries `warnings`, a list of texts; configuration warnings also go to stderr.

## `sisyphus stone`

Manage pending stones. The ids and flags choose what happens:

```bash
sisyphus stone                                    # list (a picker in a terminal)
sisyphus stone --verbose                          # list with descriptions, never a picker
sisyphus stone 0001-abcdefgh                      # show one stone
sisyphus stone 0001-abcdefgh -m "fix: clearer"    # edit its message
sisyphus stone 0001-aaaaaaaa 0002-bbbbbbbb --merge -m "feat: combined" --delete
sisyphus stone 0001-aaaaaaaa 0002-bbbbbbbb --delete
```

- No ids: lists the pending stones. In a terminal, bare `sis stone` opens a picker straight away (pick a stone, then show, edit, merge or delete it); `--verbose` prints the list with descriptions instead and opens no picker. No picker opens when there are no stones.
- One id: shows the stone; with `-m, --message` it replaces the message.
- Two or more ids with `--merge`: merges them into a new stone with `--message` (prompted in a terminal when missing). Conflicting bumps resolve to the highest; `--delete` removes the originals.
- One or more ids with `--delete`: deletes them.
- `--delete`, `--merge` or `--message` without ids opens the matching picker in a terminal and exits 2 outside one.

Several ids without `--merge` or `--delete`, `--merge` with one id, a blank `--message`, a repeated id, `--message` with `--delete` alone, or `--verbose` with ids or an action exit 2 and change no stone file. A missing id exits 1 with `_tag: "StoneNotFound"`.

With `--json`, the list prints an array of `{ path, ...stone }`, showing prints `{ path, ...stone }`, editing `{ id, message }`, merging `{ conflicts, deleted, id, mergedFrom }` and deleting `{ deleted: true, ids }`. Stone commands fail when no config exists instead of creating `.sisyphus/` with defaults.

## `sisyphus roll`

Release all pending stones: bump versions, generate changelogs, delete the stones, commit, then optionally tag, push, publish, and create provider releases. `roll --pr` prepares the release pull request instead (see [Release pull request](#release-pull-request)). Every read-only check runs before the first file changes (see [Preflight](#preflight)). Failures before an external operation roll back the commit, tags, file changes, and stones. Once an external operation starts, local state and a durable release ledger are preserved so the release can be reconciled and resumed.

```bash
sisyphus roll --dry-run
sisyphus roll -n -t -p -y
sisyphus roll --json --yes
sisyphus roll --resume
sisyphus roll --pr --dry-run
```

- `-c, --changelog` — generate changelogs (default from `changelog.generate`)
- `-n, --npm` — publish to npm (default from `release.npm`)
- `-t, --tags` — create `name@version` git tags (default from `release.tags`)
- `-p, --push` — push commits and tags (default from `release.push`)
- `-r, --create-release` — create a release on the git provider (default from `release.createRelease`)
- `--pr` — prepare or update the release pull request instead of releasing
- `--publish-only` — publish from `currentRelease` recorded by `roll --pr`, without touching files
- `--json` (global) — print a [release report](#release-report) instead of the progress lines
- `--resume` — reconcile and continue the active incomplete release
- `--abort` — abandon the incomplete release if nothing external has started: delete the release tags that still point at the release commit, reset the branch to the release's base commit with `git reset --keep` when HEAD is still the release commit (restoring the bumped files, changelogs and stones), and remove the ledger. A commit that HEAD has moved past, or a tag that now points elsewhere, is kept with a warning. Releases with external progress must use `--resume`
- `-d, --dry-run` — run every [preflight](#preflight) check and print the plan and the changelog entries without changing anything; failing checks are reported as blockers and the dry run exits 1
- `-y, --yes` — consent to the release without a question

**Consent.** A release, and a publish-only release, run only after confirmation. Without a terminal on stdin, stdout and stderr, or with `--json`, there is nobody to ask, so `roll` requires `--yes` and otherwise exits 2 before changing anything (`A non-interactive release requires --yes`, or `--json requires --yes`). `--dry-run`, `--pr`, `--resume` and `--abort` need no `--yes`.

Flags that cannot be combined (`--publish-only` with `--changelog` or `--push`, `--resume` or `--abort` with an operation flag, `--pr` with anything but `--dry-run`) exit 2. `--create-release` without both tags and push exits 2 when every value came from the command line, and 1 when one of them came from the config.

### Release report

`roll --json` writes one report to stdout, also when the release fails. The report holds `mode` (`release`, `dry-run`, `publish-only`, `resume` or `abort`), `status`, the `packages` with their old and new versions, `publishedPackages`, `tags`, `stones`, `baseCommit`, `releaseCommit`, the `operations` that were done, and:

| Field | Holds |
| --- | --- |
| `status` | `completed`, `planned` (a dry run without blockers, or stones that name only ignored packages), `blocked`, `aborted` or `failed` |
| `error` | on `failed`: `{ _tag, message, hint?, causes? }`, with a non-zero exit. Match a tag such as `ReleaseSourceChanged` rather than the text; a failure without a tag of its own has `Exit` or `Error` |
| `blockers` | on `blocked`: `[{ message, hint? }]`, the checks that would stop the release |
| `changelogs` | in a dry run: `[{ file, entry }]`, the entry each changelog file would receive (`[]` when changelogs are off) |
| `abort` | after `--abort`: `{ commitDiscarded, deletedTags }` |
| `warnings` | always, as a list of texts: packages left out by `ignore`, dependency cycles, channel problems, and npm versions not yet visible within `release.npmVisibilityTimeout` |
| `packages[].visible` | `true`, `false`, or `null` when the registry was not checked |

`roll --pr` has a document of its own (see [Release pull request](#release-pull-request)), and a misspelt option, which is refused before `roll` starts, gives the usual `{"error": ...}` document.

### Preflight

A release, a publish-only release and their dry runs run the same read-only checks before anything changes: no incomplete release in the ledger, running from the repository root, a valid commit author, a single npm dist-tag and a valid `release.build`, clean release files, release tags that do not exist yet, a push destination (a checked-out branch, a push remote with exactly one credential-free URL on the expected provider, and a working provider CLI when `--create-release` is set) and, for npm releases, a credential-free registry per package, a release checkout without index drift, no uncommitted or untracked sources outside the release files and, when a public package will be packed, no declared build output tracked by Git and no ignored file outside `node_modules` other than a declared build output (a stray `.DS_Store` or `CLAUDE.md` blocks the release here, before the release commit). A release stops at the first failure; a dry run reports every distinct failure once.

### Rejected pushes

Pushes are atomic. The release records the push remote's URL; resume and abort refuse to continue when the remote now has a different URL. The [`provider` setting](configuration.md#self-hosted-providers) only decides which provider a self-hosted URL belongs to, so a release to GitHub Enterprise, self-managed GitLab or an SSH host alias pushes, resumes and aborts like one to a public host. When the remote rejects the push and none of the release refs reached it, the release stays local: the commit, tags and ledger are kept, the push is recorded as not applied, and `roll` fails with `_tag: "ReleasePushNotApplied"`. Run `sis roll --abort` to discard the release commit and tags, update the branch and roll again, or fix the remote and run `sis roll --resume` to retry the push. A remote that diverged after part of the release landed still stops resume and abort.

### Non-interactive Git

When a run cannot ask for credentials (`--json`, `--yes`, a `CI` environment, or no terminal on stdin, stdout and stderr), every network Git command of `roll` and of `roll --pr` (`push`, `ls-remote`, `fetch`) runs with `GIT_TERMINAL_PROMPT=0` and `GCM_INTERACTIVE=never`, and appends `-o BatchMode=yes` to the effective OpenSSH command, keeping `GIT_SSH_COMMAND` or `core.sshCommand`. SSH programs that may not accept OpenSSH options (`GIT_SSH`, `ssh.variant` other than `ssh`, or a non-`ssh` program) are left unchanged. Missing credentials therefore fail fast instead of waiting for input.

### Providers and npm

Provider releases require tags to be pushed to the same repository first, so normal releases must enable `--tags --push --create-release`; publish-only releases require `--tags --create-release` and push those exact tags before creating releases.

Publishing builds each public package (see [Build](configuration.md#build)), copies the files that npm would pack to a temporary directory, writes a clean publish manifest there, and packs an immutable tarball, all before any package is uploaded. `workspace:` specifiers are resolved against actual workspace versions (`workspace:*` pins the exact version and `workspace:^`/`workspace:~` become ranges), `catalog:` specifiers are resolved from the root `catalog`/`catalogs` of `package.json` and `pnpm-workspace.yaml`, with `package.json` winning when both define one, and `devDependencies` are stripped. The `package.json` in your checkout stays as it is, and a build that changes a tracked file stops the release. Private packages (`"private": true`) are skipped, and a public package that names a private one with `workspace:` outside `devDependencies` is refused, because nobody could install it.

Publication defaults to public access and honours `publishConfig.access: "restricted"` from the immutable package manifest. Invalid access values fail before publication.

For releases with external operations, Sisyphus stores the plan, immutable artefacts, exact Git refs, and per-operation progress below Git's worktree-specific administrative directory. `--resume` verifies an ambiguous npm upload by SHA-512 integrity, verifies an ambiguous push from exact remote refs, and verifies provider releases by tag, title, and notes. When the registry reports that an ambiguous npm version does not exist, resume re-checks the durable tarball against its recorded integrity and publishes it again; npm never lets a published version be replaced, so this cannot produce a second artefact. If npm reports that version as already published but not yet listed, or the registry cannot be read, resume stops and can be run again later. For pushes and provider releases, resume stops rather than repeating an operation the external system cannot confirm. Resume runs from the recorded release commit; when HEAD is still the release's base commit with no tracked changes, as in a fresh CI checkout with a restored ledger, it checks out the release commit (detached) first.

One release runs at a time in each worktree. A release, a publish-only release, `--resume` and `--abort` hold a run lock at `$(git rev-parse --git-path sisyphus/release-run.lock)` from before they read the stones or the ledger until they exit, so a second one fails with `_tag: "ReleaseInProgress"` (`Another release is running in this repository`) before it changes anything; dry runs and `--pr` do not take it. A lock left by a process that has exited on the same host is recovered automatically; a lock whose owner ran on another host stays until you remove it and its sidecar files (`release-run.lock.*`) after making sure no release runs there, which the generated GitHub release workflow does when its job starts. The lock sits beside the ledger directory, so the CI steps that carry the ledger between attempts never restore it. While the atomic push runs, its `git push` process is recorded at `release-run.lock.push`; a run that finds that process still alive, for example because the release before it was killed during the push, fails with `ReleaseInProgress` until the push has finished, so `--abort` cannot discard a release whose push is still landing. Before `--abort`, or the rollback of a failed release, discards the release commit and tags, it claims the ledger with a compare-and-swap write; when another process changed the ledger since it was read, both stop with `_tag: "ReleaseLedgerChanged"` and keep the commit, tags and ledger for `--resume`. A failed release whose ledger could not be created leaves the stones and `.sisyphus/config.json` as it found them.

Publish-only releases verify the source hash recorded by `roll --pr`, the exact package versions, and the complete archived-stone set before creating tags or artefacts. Each refusal carries a typed `_tag`: `ReleaseNotPrepared` (no `currentRelease`, or no packages in it), `ReleaseSourceChanged` (the checkout's source differs from the one the release PR was cut from, typically because the base branch moved before the PR was merged), `ReleasePlanChanged` (the archived stones cannot be read, do not match the recorded plan hash, or do not produce the recorded versions) and `ReleaseVersionMismatch` (a package is missing from the workspace or at another version). A release refused with one of the last three can never be published from its release commit; the next `roll --pr` on the base branch carries it forward (see [Release pull request](#release-pull-request)).

### Release pull request

`roll --pr` creates or updates the `sisyphus/release` branch and PR from pending stones (and from conventional commits since the last release), archives the stones to `.sisyphus/released/<timestamp>/`, and records `currentRelease` in the config for a later `roll --publish-only`. The branch holds one commit whose subject is the PR title (`chore(release): <versions>`) and whose body is the same package and change list that `roll` writes, so a squash merge keeps a readable release commit. The PR body has a release plan table (package, old and new version, bump and why the package is released), one section per change group with breaking changes first and their breaking-change notes, what the merge will do (tags, npm, provider releases), the base commit it was prepared from (`Prepared from <base> at <sha>`, with the rule to merge it only while that commit is still the tip of the base branch) and the stones. `roll --pr` finds the open pull request by its `sisyphus/release` branch in this repository, with or without the `sisyphus-release` label, and skips pull requests from forks; when several match it prefers one carrying the label, then one based on the base branch. Updating an existing pull request restores the label if it is missing, and a failure to do so is logged as a warning without failing the run.

`roll --pr` also recovers a release that can never be published. When the base branch's `currentRelease` names a release and `release.tags` is on, it first lists that release's `name@version` tags on `origin` with `git ls-remote --refs`; when every tag is there, the release is published or past the point where the release workflow's ledger owns it, and nothing is carried. Otherwise it finds the commit that merged the release, the oldest first-parent commit that added its archive `.sisyphus/released/<timestamp>/`, and runs publish-only's checks there. It checks that commit out, with its submodules, in a temporary worktree that it removes afterwards, even when that commit is the base tip, so the verdict is the one a fresh checkout gives: your checkout, its ignored files and your submodules are never touched, and neither files that only your branch's ignore rules hide nor your branch's submodule commits can change it. When that commit is a merge that took the archive in from another line, such as a `git pull` merge pushed after the release commit, and its subject neither names `sisyphus/release` nor starts with `chore(release):` (as a merge commit of the release PR's branch does, whether it is titled by the branch or by the PR title), the commit that added the archive on that line is checked as well, and the release is carried only when the checks fail at every one of them. When they pass on that line, the merge is taken for a pull merge after a sound release and `roll --pr` warns; if publish-only refused the release at that merge, copy the stones of its archive into `.sisyphus/stones/` and remove `currentRelease` on the base branch, so that the next release PR carries them. When they pass, the release is sound (published, waiting for approval or resumable) and is not carried, unless [`release.replaceWaiting`](#replacing-a-release-that-waits) is on. When they fail with `ReleaseSourceChanged`, `ReleasePlanChanged` or `ReleaseVersionMismatch`, it warns and carries the stones of the release's archive, as the base tip holds it, into the new release PR, numbering commit stones after them, and the PR body gains an "Unpublished release carried forward" section. Versions roll forward from `package.json`, so the refused versions are never reused: they stay a gap on npm and in the tags, their changelog section and old archive stay, and their changes repeat under the next versions. It fails closed rather than guess: `_tag: "ReleaseCommitNotFound"` when no first-parent commit added the archive or only a shallow clone's boundary does (fetch the full history with `git fetch --unshallow origin <base>`), and `_tag: "UnpublishedReleaseUnreadable"` when the release can never be published but the base tip's archive does not hold exactly the stones that `currentRelease` names, or the merging commit records no `currentRelease`; restore the archive on the base branch and run it again. Both leave the remote untouched and restore your checkout. To drop an unpublished release instead of carrying it, remove `currentRelease` from `.sisyphus/config.json` on the base branch.

#### Replacing a release that waits

A release can wait for its approval while newer changes land. By default both are published, one after the other. With `release.replaceWaiting` on, `roll --pr` carries the stones of the waiting release into the next release PR, so that only the newest release needs to go out. It does so only when

- `release.tags` and `release.push` are on and none of the waiting release's tags is on `origin`. The tags are pushed before anything is published, so a release with any of its tags there has begun and is left to finish.
- a newer stone or commit releases a package. Otherwise `roll --pr` ends with `skipped`, and the release keeps waiting.

The report names the release under `carried` with the reason `ReleaseReplaced`. Versions roll forward as for a release that can never be published, so the replaced versions stay a gap. That keeps both releases publishable until one of them is: when the waiting release is approved after all, run `roll --pr` again, and the release PR drops what has been published.

Sisyphus does not touch the workflow run of the replaced release. Cancel it when the newer release merges, and only while it waits: a cancelled publication leaves versions unpublished. On GitHub the workflow `sis-replace-release.yml`, which [`init --ci`](#ci-workflows) writes, does that for you. On GitLab use its `interruptible` flag and resource groups.

With `release.npm` on, `roll --pr` and its dry run refuse a release that has no single npm dist-tag, such as one that mixes stable and prerelease public packages, or two prerelease channels, or one on a channel called `latest`. `roll --publish-only` could never publish it to npm, and would say so only once its versions are on the base branch. For a release that is not meant for npm, turn `release.npm` off in the config, because `--pr` takes no `--no-npm`.

`--pr` takes only `--dry-run`; the release settings come from the config. Any other `roll` option exits 2 before Git runs. Run it from a clean working tree; commit or stash local changes first. It restores the original branch or detached checkout after preparing or previewing the release PR. `--dry-run` previews the fetched base without creating or resetting the local release branch.

The release is prepared from the base branch's own `.sisyphus/config.json`, read after checking it out, so settings and baselines on your current branch do not leak into it. `lastStone` is set to the base commit the release was cut from. Stones generated from commits are validated before they are written. If preparation fails, the changes on `sisyphus/release` are discarded and your branch is restored untouched. Git output never reaches stdout, and with `--json` the command prints `{"status", "title", "packages", "stones", "pr"}` where `status` is `skipped`, `dry-run`, `created` or `updated`, plus `carried: { commit, timestamp, reason, packages: [{ name, version }] }` only when it carries an unpublishable release; a failure prints the usual `{"error": ...}` document, never the release report.

## `sisyphus init`

Create or edit `.sisyphus/config.json`, or install the CI workflows with `--ci`. Every form field has a matching flag (`--single`, `--tag`, `--npm`, `--tags`, `--push`, `--create-release`, `--changelog`, `--root-changelog`, `--commit-author`, `--commit-email`, `--commit-message`). Run without setting flags in a terminal, `init` opens the form (also reachable from the `sis -i` menu); with setting flags, or without a terminal, it is flag-driven.

- On a new project, `init` writes the settings that differ from the defaults and records the current HEAD as `lastStone`, the baseline for `version --from-commits`.
- On an existing config, setting flags require `--force`, which merges the given values into the file; without `--force` the command fails and changes nothing. With no flags and no terminal it records a missing baseline when HEAD resolves (status `updated`) and otherwise reports the config as unchanged.
- `--default --force` resets every setting to its default while keeping `lastStone` and `currentRelease`. `--default` alone on an existing config fails, and it cannot be combined with setting flags.
- An existing `lastStone` is never moved by `init`.

With `--json`, `init` prints `{"status", "path", "lastStone"}`, where `status` is `created`, `updated`, `reset` or `unchanged`.

### CI workflows

`init --ci <all|create-stone|release>` detects your provider (GitHub Actions or GitLab CI) from `origin` or the [`provider` setting](configuration.md#self-hosted-providers) and installs workflow templates: a create-stone workflow that turns merged PRs into stones with `sis version --from-pr` and maintains the release PR with `sis roll --pr`, and a release workflow that publishes when the release PR merges. With `release.replaceWaiting` on, `release` and `all` also write `sis-replace-release.yml` on GitHub, which [cancels a waiting release that a newer one replaces](github-actions.md#a-release-that-waits-for-approval). `-d, --dry-run` previews even when the workflow files already exist, marks those files `(would overwrite)` and needs no `--yes`; `-y, --yes` overwrites existing files, which otherwise fail with `_tag: "WorkflowsExist"` outside a terminal. Another `--ci` value, or `--ci` with setting flags, `--force` or `--default`, exits 2, and so do `--dry-run` and `--yes` without `--ci`. A provider other than GitHub or GitLab exits 1 with `_tag: "UnsupportedCiProvider"`. On GitLab both workflows share `.gitlab-ci-sisyphus.yml`, so a partial selection keeps the jobs of the other workflow already in that file.

The workflows are written for a default branch called `main` on GitHub; [GitHub Actions](github-actions.md#pull-request-flow) lists what to check before you commit them. They install Bun and the exact Sisyphus version that generated them (`bun add --global @r5n/sisyphus@<version>`); run `init --ci <selection> --yes` again to upgrade them, as `sis --help` suggests when they pin another version. That writes the files anew, so repeat your own changes to them.

The GitLab include file does not define `stages:`, which would replace the host pipeline's stages; add the `sisyphus` stage to your own `.gitlab-ci.yml` as the printed next steps show.

The GitHub create-stone job checks out the PR's base branch and pushes the stone commit to it explicitly; when the branch moved in the meantime, it rebases the stone commit onto it and retries, up to five attempts. A separate `release-pr` job then updates the release PR from the latest base branch. It shares one concurrency group per base branch with the push-triggered job, so release PR updates from concurrent merges run one at a time instead of racing to force-push `sisyphus/release`. Stone creation stays outside that group: GitHub keeps only one pending run per group and cancels the older one, which would drop a stone, whereas a cancelled release PR update is covered by the next one. The GitHub steps that run `sis` pass the job's token as `GITHUB_TOKEN` and `GH_ENTERPRISE_TOKEN`, because `gh` reads only the latter for a [GitHub Enterprise Server](configuration.md#self-hosted-providers) host.

The GitLab jobs run on `oven/bun:debian`, because Sisyphus has no binary for Alpine. A `.gitlab-ci-sisyphus.yml` that names `oven/bun:alpine` comes from an earlier version, and `sis` stops there with `unsupported platform`. Write it again with `sis init --ci all --yes` (or the selection that you installed), or change the image and replace the `apk add` lines with `apt-get update && apt-get install -y --no-install-recommends git curl ca-certificates`, and `nodejs npm` for the release job. `curl` carries every call to the GitLab API.

The generated GitLab workflows require `GITLAB_TOKEN` with API access and repository write permission; `SIS_PUSH_TOKEN` can supply a separate repository write credential. They configure a credential-free origin URL and a credential helper for both stone and release-branch pushes. Both GitLab jobs use the `sisyphus-release-mr` [resource group](https://docs.gitlab.com/ci/resource_groups/), which runs them one at a time and queues the rest without dropping any, and the stone push rebases onto a moved default branch and retries like the GitHub job. Automatic MR detection expects GitLab's standard merge commit title and `See merge request <project>!<number>` footer. Use merge commits for release merge requests; squash, rebase and custom commit messages require adapting the rules or running the release job manually.

The generated release workflows keep the recovery ledger between attempts, so retrying a failed release job resumes it. On github.com the ledger is the run's `sisyphus-release-state` artifact, because the run that a merged pull request starts cannot write the Actions cache; on other hosts, such as GitHub Enterprise Server, which does not support artifact actions v4 and later, it is cached per workflow run. Either way, re-run the failed job rather than starting a new run. GitLab clones afresh and caches the ledger per commit with `when: always`, skipping the upload when the ledger holds no release; retries on a different runner need a [distributed runner cache](https://docs.gitlab.com/runner/configuration/autoscale/#distributed-runners-caching), otherwise only the runner that saved the ledger can restore it.

## Migrating from 0.15

0.16 folds fifteen command nodes into five commands. Every removed path is a retired command: running it, `sis help <path>` or `<path> --help` exits 2 with `_tag: "RetiredCommand"` and a hint naming the replacement.

| 0.15 | Now |
| --- | --- |
| `sis stone list` | `sis stone` |
| `sis stone show <id>` | `sis stone <id>` |
| `sis stone edit <id> -m <text>` | `sis stone <id> --message <text>` |
| `sis stone merge <id...> -m <text>` | `sis stone <id> <id> --merge --message <text>` |
| `sis stone delete <id>` | `sis stone <id> --delete` |
| `sis stone list -v` | `sis stone --verbose` |
| `sis pr -u <url>` | `sis version --from-pr --url <url>` |
| `sis pr -m <text>` / `-p <list>` | `sis version --from-pr --message <text>` / `--packages <list>` |
| `sis actions release-pr` | `sis roll --pr` |
| `sis actions init --all` | `sis init --ci all` |
| `sis actions init --create-stone` / `--release` | `sis init --ci create-stone` / `--ci release` |
| `sis roll --preview` | `sis roll --dry-run` (the report carries `changelogs`) |
| `sis roll --preview --keep`, `sis roll --no-commit` | removed; for a local release, roll without `--tags`, `--push` and `--npm` |
| `sis check --config` | removed; read `.sisyphus/config.json` |
| `sis migrate` | removed; install 0.15, which needs Bun, once to import changesets: `bun add --global @r5n/sisyphus@0.15 && sis migrate` |

Under `version`, `-m` means `--minor` and `-p` means `--patch`, so `sis pr`'s short `-m` and `-p` do not carry over: `--from-pr` refuses them with exit 2. `sis stone <ids> --delete --json` prints `{ deleted: true, ids: [...] }` instead of `{ deleted: true, id }`.

Workflows generated by 0.15 call `sis pr` and `sis actions release-pr` and pin `@r5n/sisyphus@0.15.x`, so they keep working until you regenerate them; run `sis init --ci all --yes` (or the selection you installed) to move them to the new commands. A release PR prepared by 0.15 still publishes with `roll --publish-only`, and an interrupted 0.15 roll still resumes.

The `roll --json` report no longer has the `preview` mode, the `previewed` status or the `preview` field; a dry run reports `changelogs: [{ file, entry }]` instead. `version` errors name `--from-commits`, and conflicting `version`, `stone`, `roll` and `init` options exit 2 instead of 1.
