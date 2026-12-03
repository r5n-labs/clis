# Command reference

[Sisyphus](../README.md) / Command reference

## Behaviour shared by every command

- **Flags are kebab-case** in help and examples (`--dry-run`, `--from-commits`, `--create-release`). The camelCase spellings (`--dryRun`) are still accepted.
- **Parsing is strict.** An unknown option, a missing option value or a malformed number stops the command before it touches anything. The old per-command lenience, where `stone delete --dry-run` failed only inside the command, is gone.
- **`-j, --json` is global.** Every command that produces data accepts it and writes exactly one JSON document to stdout; progress, prompts and warnings go to stderr. A failure writes `{"error": {"_tag", "message", "hint", "exitCode", "causes"}}` instead. `roll --json` keeps its release report (see below). The per-command `-j` options of `stone list` and `stone show` were replaced by this flag, and `--json` never prompts: a command that would need an answer fails instead (see the exit codes below).
- **Exit codes:** `0` success (including a cancelled prompt), `1` failure, `2` usage error (unknown option, missing option value, a prompt that cannot be shown because stdin or stdout is not a terminal or `--json` is set, or `roll` run without `--yes` where it cannot ask for consent). Commands that check for a missing answer before prompting exit `1` with a plain error instead: `version` without a message or package selection, `migrate` without `--yes`, `actions init` without a workflow flag, and the `stone` subcommands without an id or `--message`.
- **Prompts need a terminal on both stdin and stdout.** With stdin closed or redirected, commands no longer treat a terminal on stdout as interactive; they fail fast instead of exiting 0 after an empty prompt.
- **A broken config fails fast.** Malformed JSON or a wrongly typed key in `.sisyphus/config.json` stops every command that reads the config with the file path and the offending key, instead of silently falling back to defaults. `actions init` reads the `provider` setting, so a broken config stops it too. The `stone` subcommands also refuse to run before `sis init`.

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
- `-b, --bump` — Apply `major`, `minor`, or `patch` to every selected package
- `-d, --dry-run` — Preview without writing stones
- `-f, --filter` — Constrain interactive choices, explicit package lists, or commit analysis by package name
- `--from-commits` — Generate stones from conventional commits instead of manual selections
- `-M, --major` — Comma-separated packages receiving a major bump
- `--message` — Stone message; required for non-interactive manual selection
- `-m, --minor` — Comma-separated packages receiving a minor bump
- `-p, --patch` — Comma-separated packages receiving a patch bump
- `-t, --tag` — Prerelease tag (alpha, beta, rc, etc.)
- `-y, --yes` — Skip confirmation

With `--json`, `version` prints `{"dryRun", "stones"}`, where `stones` lists the stones it created (or would create).

Packages that depend on the bumped ones are picked up automatically and get a dependency (patch-level) bump.

The message and optional description can also be supplied as positional arguments. Do not combine a positional message
with `--message`.

## `sisyphus check`

Show the root package, workspace packages, and pending stones with the versions they will produce, then the combined release that `roll` would make from all pending stones together. `--json` for machine-readable output (used in CI), `-c, --config` to include the resolved config.

The `release` section (`{"releasable", "errors", "packages"}` in JSON) merges every pending stone the way `roll` does, so stones that cannot be released together, such as an untagged stone and a `beta` stone, are reported before the release fails. `check` still exits 0 in that case; read `release.releasable` to gate on it.

## `sisyphus stone`

Manage pending stones: `list` (`-v` for details), `show <id>`, `edit <id> -m "new message"`, `merge <id...> -m "message"` (`--delete` removes the originals; conflicting bumps resolve to the highest), `delete <id>`. Subcommands prompt for a stone when no id is given and a terminal is attached. Every subcommand accepts the global `--json`.

`stone merge` no longer has a `-d` shortcut, because `-d` means `--dry-run` everywhere else; pass `--delete` in full. Stone commands fail when no config exists instead of creating `.sisyphus/` with defaults.

## `sisyphus roll`

Execute a release from all pending stones: bump versions, generate changelogs, delete the stones, commit, then optionally tag, push, publish, and create provider releases. Every read-only check runs before the first file changes (see [Preflight](#preflight)). Failures before an external operation roll back the commit, tags, file changes, and stones. Once an external operation starts, local state and a durable release ledger are preserved so the release can be reconciled and resumed.

```bash
sisyphus roll --dry-run
sisyphus roll -n -t -p -y
sisyphus roll --json --yes
sisyphus roll --resume
```

- `-c, --changelog` — generate changelogs (default from `changelog.generate`)
- `-n, --npm` — publish to npm (default from `release.npm`)
- `-t, --tags` — create `name@version` git tags (default from `release.tags`)
- `-p, --push` — push commits and tags (default from `release.push`)
- `-r, --create-release` — create a release on the git provider (default from `release.createRelease`)
- `--no-commit` — skip the release commit (also disables tags, push, and provider release)
- `--preview` — write the changelogs, report their paths and text, then revert them; an interactive run asks first, and `--yes`, `--json` and non-interactive runs revert without asking
- `--keep` — with `--preview`, keep the written changelogs instead of reverting them, without a prompt; `--keep` without `--preview` is an error
- `--publish-only` — publish from `currentRelease` recorded by `actions release-pr`, without touching files
- `--json` (global) — print a machine-readable release report on stdout instead of the interactive output; stdout holds exactly that document, also when the release fails (`status: "failed"` with an `error`, followed by a non-zero exit). The report carries a required `warnings` string array listing ignore exclusions, cycle-order caveats, channel problems, and npm versions not yet visible within `release.npmVisibilityTimeout`; each package reports `visible` as `true`, `false`, or `null` when unchecked. A dry run whose checks fail reports `status: "blocked"` with a `blockers` array of `{ message, hint? }`; a preview reports `status: "previewed"` with `preview: { kept, changelogs: [{ file, content }] }`, where `kept` says whether the files are still on disk (this replaces the former `changelogFiles` list); an abort reports `abort: { commitDiscarded, deletedTags }`
- `--resume` — reconcile and continue the active incomplete release
- `--abort` — abandon the incomplete release if nothing external has started: delete the release tags that still point at the release commit, reset the branch to the release's base commit with `git reset --keep` when HEAD is still the release commit (restoring the bumped files, changelogs and stones), and remove the ledger. A commit that HEAD has moved past, or a tag that now points elsewhere, is kept with a warning. Releases with external progress must use `--resume`
- `-d, --dry-run` — run every [preflight](#preflight) check and print the plan without changing anything; failing checks are reported as blockers and the dry run exits 1
- `-y, --yes`

**Consent.** A release, and a publish-only release, run only after confirmation. Without a terminal on both stdin and stdout, or with `--json`, there is nobody to ask, so `roll` now requires `--yes` and otherwise exits 2 before changing anything (`A non-interactive release requires --yes`, or `--json requires --yes`). Previously a non-interactive `roll` proceeded without consent. `--dry-run`, `--preview`, `--resume` and `--abort` need no `--yes`.

Usage errors such as a misspelt option are reported by the framework, so `roll --json` prints `{"error": {"_tag": "UsageError", ...}}` with exit code 2 for them instead of a release report. Error hints name flags in kebab-case.

### Preflight

A release, a publish-only release and their dry runs run the same read-only checks before anything changes: no incomplete release in the ledger, running from the repository root, a valid commit author, a single npm dist-tag and a valid `release.build`, clean release files, release tags that do not exist yet, a push destination (a checked-out branch, a push remote with exactly one credential-free URL on the expected provider, and a working provider CLI when `--create-release` is set) and, for npm releases, a credential-free registry per package, a release checkout without index drift, no uncommitted or untracked sources outside the release files and, when a public package will be packed, no declared build output tracked by Git and no ignored file outside `node_modules` other than a declared build output (a stray `.DS_Store` or `CLAUDE.md` blocks the release here, before the release commit). A release stops at the first failure; a dry run reports every distinct failure once. Previously most of these checks ran after the release commit and tags had been created, and a dry run skipped them.

### Rejected pushes

Pushes are atomic. The release records the push remote's URL; resume and abort refuse to continue when the remote now has a different URL. The [`provider` setting](configuration.md#self-hosted-providers) only decides which provider a self-hosted URL belongs to, so a release to GitHub Enterprise, self-managed GitLab or an SSH host alias pushes, resumes and aborts like one to a public host. When the remote rejects the push and none of the release refs reached it, the release stays local: the commit, tags and ledger are kept, the push is recorded as not applied, and `roll` fails with `_tag: "ReleasePushNotApplied"`. Run `sis roll --abort` to discard the release commit and tags, update the branch and roll again, or fix the remote and run `sis roll --resume` to retry the push. A remote that diverged after part of the release landed still stops resume and abort.

### Non-interactive Git

When a run cannot ask for credentials (`--json`, `--yes`, a `CI` environment, or no terminal on stdin and stdout), every network Git command of `roll` and of `actions release-pr` (`push`, `ls-remote`, `fetch`) runs with `GIT_TERMINAL_PROMPT=0` and `GCM_INTERACTIVE=never`, and appends `-o BatchMode=yes` to the effective OpenSSH command, keeping `GIT_SSH_COMMAND` or `core.sshCommand`. SSH programs that may not accept OpenSSH options (`GIT_SSH`, `ssh.variant` other than `ssh`, or a non-`ssh` program) are left unchanged. Missing credentials therefore fail fast instead of waiting for input.

### Providers and npm

Provider releases require tags to be pushed to the same repository first, so normal releases must enable `--tags --push --create-release`; publish-only releases require `--tags --create-release` and push those exact tags before creating releases.

Publishing builds each public package, rewrites its `package.json` to a clean publish manifest, and packs an immutable tarball before any package is uploaded. `workspace:` specifiers are resolved against actual workspace versions (`workspace:*` pins the exact version and `workspace:^`/`workspace:~` become ranges), `catalog:` specifiers are resolved from the root `catalog`/`catalogs`, and `devDependencies` are stripped. The source manifest is restored after packing, even if preparation fails. Private packages (`"private": true`) are skipped.

Publication defaults to public access and honours `publishConfig.access: "restricted"` from the immutable package manifest. Invalid access values fail before publication.

For releases with external operations, Sisyphus stores the plan, immutable artefacts, exact Git refs, and per-operation progress below Git's worktree-specific administrative directory. `--resume` verifies an ambiguous npm upload by SHA-512 integrity, verifies an ambiguous push from exact remote refs, and verifies provider releases by tag, title, and notes. When the registry reports that an ambiguous npm version does not exist, resume re-checks the durable tarball against its recorded integrity and publishes it again; npm never lets a published version be replaced, so this cannot produce a second artefact. If npm reports that version as already published but not yet listed, or the registry cannot be read, resume stops and can be run again later. For pushes and provider releases, resume stops rather than repeating an operation the external system cannot confirm. Resume runs from the recorded release commit; when HEAD is still the release's base commit with no tracked changes, as in a fresh CI checkout with a restored ledger, it checks out the release commit (detached) first.

Npm publication requires a release commit, so it cannot be combined with `--no-commit`. Publish-only releases verify the source hash recorded by `actions release-pr`, the exact package versions, and the complete archived-stone set before creating tags or artefacts.

## `sisyphus pr`

Create a stone from a pull or merge request (GitHub via authenticated `gh`; GitLab via `GITLAB_TOKEN` or `glab`). GitHub Enterprise, self-managed GitLab and SSH host aliases need the [`provider` setting](configuration.md#self-hosted-providers); the URL must be on the repository's own host. Reads title, body, labels, commits, and changed files; the bump type comes from labels via `pr.labelMapping`, the title, `-b/--bump`, or a prompt. Explicit `--bump` accepts `major`, `minor`, or `patch`. PRs matching `pr.skip` (labels, authors, title patterns) are ignored.

Provider file analysis preserves both sides of renames. It stops before writing a stone when it cannot establish a complete file list, including GitHub's [3,000-file response limit](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests-files) and [GitLab overflow responses](https://docs.gitlab.com/api/merge_requests/#retrieve-merge-request-changes).

A merged PR that changes only root files, or files outside any workspace package, is skipped with exit 0 instead of failing; with `--packages` it still fails, because the requested packages are not affected.

With `--json`, `pr` prints `{"status", "pr", "reason", "stoneId", "stone"}`. `status` is `created`, `skipped` (with `reason.code` `skip-label`, `skip-author`, `skip-title`, `ignored-only` or `no-affected-packages`), `dry-run` or `declined`. The generated CI workflows read `status` instead of searching the human output for `Skipping:`, and fail the job when `sis pr` fails.

```bash
sisyphus pr -u https://github.com/org/repo/pull/123 -y
sisyphus pr -u https://github.com/org/repo/pull/123 -y --json
```

## `sisyphus migrate`

Convert an existing `.changeset/` directory to stones and map supported changeset config (`ignore`, `commit`, `access`, `changelog`) onto the Sisyphus config. `-d, --dry-run` previews without writing; non-interactive migration requires `-y, --yes`.

A changeset that fails to parse stops the migration, including a dry run, and no stones are written; the error names each file with its reason (no front matter, no closing `---`, invalid YAML, or a value that is not a bump type), so fix or remove the listed files first. An empty changeset, such as the `---`/`---` file `changeset add --empty` writes, records that no release is needed: it is skipped with a note instead of failing the migration, and when every changeset is empty the command reports that there is nothing to migrate. Changesets already migrated to a pending stone (same message, description and bumps) are skipped, so running `migrate` again does not create duplicates. Remove `.changeset/` once you have checked the stones. With `--json`, `migrate` prints `{"alreadyMigrated", "created", "dryRun", "planned", "skipped"}`, where `skipped` lists the empty changesets.

## `sisyphus actions`

CI integration. `actions init` detects your provider (GitHub Actions or GitLab CI) from `origin` or the [`provider` setting](configuration.md#self-hosted-providers) and installs workflow templates: a create-stone workflow that turns merged PRs into stones and maintains a release PR, and a release workflow that publishes when the release PR merges (`--all`, `--create-stone`, `--release`, `-d`, `-y`). `actions release-pr` creates or updates the `sisyphus/release` branch and PR from pending stones (and from conventional commits since the last release), archives the stones to `.sisyphus/released/<timestamp>/`, and records `currentRelease` in the config for a later `roll --publish-only`. The branch holds one commit whose subject is the PR title (`chore(release): <versions>`) and whose body is the same package and change list that `roll` writes, so a squash merge keeps a readable release commit. The PR body has a release plan table (package, old and new version, bump and why the package is released), one section per change group with breaking changes first and their `BREAKING CHANGE` notes, what the merge will do (tags, npm, provider releases) and the stones.

Generated workflows install the exact Sisyphus version that generated them (`bun add --global @r5n/sisyphus@<version>`); run `actions init` again to upgrade them. `actions init --dry-run` previews even when the workflow files already exist, marks those files `(would overwrite)` and needs no `--yes`. The GitLab include file no longer defines `stages:`, which would replace the host pipeline's stages; add the `sisyphus` stage to your own `.gitlab-ci.yml` as the printed next steps show. The GitHub create-stone job checks out the PR's base branch and pushes the stone commit to it explicitly; when the branch moved in the meantime, it rebases the stone commit onto it and retries, up to five attempts. A separate `release-pr` job then updates the release PR from the latest base branch. It shares one concurrency group per base branch with the push-triggered job, so release PR updates from concurrent merges run one at a time instead of racing to force-push `sisyphus/release`. Stone creation stays outside that group: GitHub keeps only one pending run per group and cancels the older one, which would drop a stone, whereas a cancelled release PR update is covered by the next one. Run `actions init --all --yes` again to install this layout. The GitHub steps that run `sis` pass the job's token as `GITHUB_TOKEN` and `GH_ENTERPRISE_TOKEN`, because `gh` reads only the latter for a [GitHub Enterprise Server](configuration.md#self-hosted-providers) host.

Run `actions release-pr` from a clean working tree; commit or stash local changes first. It restores the original branch or detached checkout after preparing or previewing the release PR. `--dry-run` previews the fetched base without creating or resetting the local release branch.

The release is prepared from the base branch's own `.sisyphus/config.json`, read after checking it out, so settings and baselines on your current branch do not leak into it. `lastStone` is set to the base commit the release was cut from. Stones generated from commits are validated before they are written. If preparation fails, the changes on `sisyphus/release` are discarded and your branch is restored untouched. Git output no longer reaches stdout, and with `--json` the command prints `{"status", "title", "packages", "stones", "pr"}` where `status` is `skipped`, `dry-run`, `created` or `updated`.

The generated GitLab workflows require `GITLAB_TOKEN` with API access and repository write permission; `SIS_PUSH_TOKEN` can supply a separate repository write credential. They configure a credential-free origin URL and a credential helper for both stone and release-branch pushes. Both GitLab jobs use the `sisyphus-release-mr` [resource group](https://docs.gitlab.com/ci/resource_groups/), which runs them one at a time and queues the rest without dropping any, and the stone push rebases onto a moved default branch and retries like the GitHub job. Automatic MR detection expects GitLab's standard merge commit title and `See merge request <project>!<number>` footer. Use merge commits for release merge requests; squash, rebase and custom commit messages require adapting the rules or running the release job manually.

The generated release workflows keep the recovery ledger between attempts, so retrying a failed release job resumes it. On github.com the ledger is the run's `sisyphus-release-state` artifact, because the run that a merged pull request starts cannot write the Actions cache; on other hosts, such as GitHub Enterprise Server, which does not support artifact actions v4 and later, it is cached per workflow run. Either way, re-run the failed job rather than starting a new run. GitLab clones afresh and caches the ledger per commit with `when: always`, skipping the upload when the ledger holds no release; retries on a different runner need a [distributed runner cache](https://docs.gitlab.com/runner/configuration/autoscale/#distributed-runners-caching), otherwise only the runner that saved the ledger can restore it.

## `sisyphus init`

Create or edit `.sisyphus/config.json`. Every form field has a matching flag (`--single`, `--tag`, `--npm`, `--tags`, `--push`, `--create-release`, `--changelog`, `--root-changelog`, `--commit-author`, `--commit-email`, `--commit-message`). Run without setting flags in a terminal, `init` opens the form (also reachable from the `sis -i` menu); with setting flags, or without a terminal, it is flag-driven.

- On a new project, `init` writes the config and records the current HEAD as `lastStone`, the baseline for `version --from-commits`.
- On an existing config, setting flags require `--force`, which merges the given values into the file; without `--force` the command fails and changes nothing. With no flags and no terminal it reports the config as unchanged.
- `--default --force` resets every setting to its default while keeping `lastStone`, `currentRelease` and the stone list. `--default` alone on an existing config fails, and it cannot be combined with setting flags. `-d` is no longer a shortcut for `--default`.
- An existing `lastStone` is never moved by `init`.

With `--json`, `init` prints `{"status", "path", "lastStone"}`, where `status` is `created`, `updated`, `reset` or `unchanged`.
