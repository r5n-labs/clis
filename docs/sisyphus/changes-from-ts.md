# Changes from the TypeScript Sisyphus

[Sisyphus](../../pkg/sisyphus/README.md) / Changes from the TypeScript Sisyphus

Sisyphus up to 0.17 was written in TypeScript and ran on Bun. Since 0.18 it is a native binary written in Blood. It keeps the features, `_tag`s, messages and JSON documents of 0.17 unless this page says otherwise. The first section is what an upgrade needs; the tables after it list the single differences with their reasons.

## Before you upgrade

- **Platforms.** There are binaries for macOS on arm64 and for Linux on x64 and arm64 with glibc or as a static musl program; the [README](../../pkg/sisyphus/README.md#install) names the versions. On Windows and Intel Macs only the old line is left. Install it with `npm install -g @r5n/sisyphus@0.17`; it needs Bun and gets no further releases.
- **What stays.** Commands, options, JSON documents and exit codes stay as they were, and so do the config, the stones and the release PR. A release prepared by 0.17 still publishes, and one that 0.17 left unfinished still resumes.
- **GitLab** operations need `curl`, and the GitLab jobs that `sis init --ci` writes use an [image with `apt-get`](commands.md#ci-workflows).
- **Flags take no value.** `--npm=false` and the like are refused with exit code 2: use `--no-npm`.
- **Questions** are drawn on stderr, so they need a terminal there as well as on stdin and stdout. Other text output has no colour, except that a terminal shows `error:` in red and dims the hint of a failure.
- **Patterns.** `commits.skip.messagePatterns`, `pr.skip.titlePatterns` and the version patterns of release units are PCRE instead of JavaScript regular expressions. The common syntax is the same.
- **Short config.** The `.sisyphus/config.json` of a new project holds only the settings that differ from the defaults. An existing file needs no change.

## Configuration

| Difference | Reason |
| --- | --- |
| A new project's `.sisyphus/config.json` holds only `$schema` and the settings that differ from the defaults, instead of every default (about 90 lines). | Both versions merge the file over the same defaults, so the short file means the same thing, and a person reads only what their project changed. |
| A new config names its schema at `…/develop/pkg/sisyphus/schema.json` instead of `…/develop/packages/sisyphus/schema.json`. | The sources moved. The former address answers no longer, which only an editor notices: `sis` never reads it. Change `$schema` in an existing config by hand to get the completion back. |
| The keys `plugins`, `scripts`, `stones` and `changelog.template` are accepted and ignored, and warn that they have no effect since 0.18 and should be removed. Unknown keys are allowed and warn on stderr with their path and, when one is close, the key that was probably meant. | 0.17 ignored these keys without a word; the warnings tell you about a misspelt key or a dead setting while keeping unknown keys allowed for forward compatibility. |
| Saving changes only the keys that a command sets, where 0.17 also added every default the file lacked. The layout of the file is kept. | A release commit then shows only what the release changed. |
| The file is replaced through a temporary file renamed into place, so a custom file mode is not kept. | A crash cannot leave a half-written config, and the config holds no secret, so its mode carries no meaning. |
| `provider.apiUrl` is checked by rules of Sisyphus's own instead of JavaScript's `URL`: percent-encoding, international host names and `..` segments are kept as written, and a bare `?` or `#` at the end is refused. | Blood has no JavaScript `URL`. An ordinary http or https address gives the same result. |

## Workspace scan

| Difference | Reason |
| --- | --- |
| Packages are listed in path order, also in the pickers of `sis version` and by `--bump <type> --all`, whatever the order of the `workspaces` patterns and of the directory listing. | The order of 0.17 came from the file system and could differ between machines; a fixed order makes `check`, plans and release commits reproducible. |
| When the root `package.json` has no `workspaces`, the `packages` list of `pnpm-workspace.yaml` gives the workspace patterns, and its `catalog`/`catalogs` resolve `catalog:` specifiers; `workspaces` and the `package.json` catalogs win when both exist. The file is read with a strict subset of YAML, and an anchor, tag, multi-line string or tab indentation in one of these keys fails with `_tag` `InvalidWorkspaces` naming the file, line and what was expected. Sisyphus still includes the root package only when a pattern names it, unlike pnpm, which adds it unconditionally. | 0.17 read only `package.json`, so a pnpm repository failed with `NoWorkspaces`; reading `pnpm-workspace.yaml` without a YAML dependency needs a small strict reader that refuses what it cannot read rather than risk losing an exclusion. |
| `NoWorkspaces` and the hints for an unresolved catalog or workspace package name `pnpm-workspace.yaml` beside `package.json`. | The workspace and catalogs can now come from either file. |
| A workspace directory that exists but cannot be listed fails with `_tag` `WorkspaceUnreadable` naming it; a missing one is skipped. | A package must never drop out of a release silently because its directory is unreadable. |
| A workspace `package.json` without a `name` fails with `_tag` `InvalidPackage` naming the file. | 0.17 kept such a package under the name `undefined`. |
| The other failures of the scan have a `_tag` and a hint too: `InvalidWorkspaces` (an entry of `workspaces` that is not a string), `NoWorkspaces`, `PackageUnreadable` (`Could not read <file>`, also for malformed JSON) and `DuplicatePackage`. | A workflow can tell the failures apart by `_tag`; 0.17 threw them without one. |
| Workspace patterns, exclusions included, are read like paths: `.` segments and empty segments are dropped, so `packages/*/`, `./tools` and `.` name `packages/<name>`, `tools` and the root, `/tools` names `tools`, and `!packages/old/` leaves `packages/old` out. | 0.17 found nothing for `/tools`, and an exclusion with a `/` at its end left nothing out, so that the package could be released. |
| A glob with several stars before a group whose branch starts with a class that takes a `/` itself, such as `****/**/{[!a],b}`, rejects a path such as `aa/` that `Bun.Glob`, which 0.17 used, matches. This and the next row concern every glob: `workspaces`, `ignore` and build outputs. | `Bun.Glob` lets the class take the `/` at the end of a segment there, and only there. In a million random pairs with many stars and groups 1 differed, of this kind; in a million pairs of ordinary patterns none did. |
| A few globs with a `!(..)` that has a branch for the empty text, inside `*(..)` or `+(..)`, such as `*(*(a\|!()))`, decide some paths differently from `Bun.Glob`. | What a repetition does when nothing was taken depends there on the order in which `Bun.Glob` tries things. In a million random pairs whose patterns may have this 13 differed. In as many pairs without a `!(..)` in a repetition none did, and neither did any of 200,000 random lists of workspace patterns over a tree of packages. |

## Versions, stones and commits

| Difference | Reason |
| --- | --- |
| Stones, archived stones and changelogs are written through a temporary file renamed into place. | A crash or a full disk can no longer leave a half-written stone that the next run refuses to parse. |
| Where the commits are read from Git, a moved file counts for the package that it left as well as for the one that it is in now: in `version --from-commits`, in the stones that `roll --pr` makes from commits, and in `version --from-pr` unless it takes the file list of the provider. | 0.17 let Git report only the new path, so the package that lost the file got no release. The file lists of GitHub and GitLab always gave both. |
| A stone file or archive that cannot be listed, read or written fails with `_tag` `StoneStorage`, a changelog with `ChangelogFailed` and a manifest with `PackageUpdateFailed`, each naming the file and the cause. A manifest is checked before anything is written. | 0.17 passed the raw error of the runtime on. |
| In a shallow clone that holds the baseline but too little of the history around it, `version --from-commits` and `roll --pr` exit 1 with the hint `Run: git fetch --unshallow`. So does `version --from-pr` when the history is too short for the commits of an open request, or of one whose merge commit is in the clone together with its parents. | 0.17 took what Git lists there, the commit at the cut with every file of the repository and commits from before the range, so a stone could name packages that nobody had changed. |
| `version --from-pr` applies `pr.skip` before it reads the commits and files of the request. | 0.17 read them first, so a request that it was told to skip failed when they could not be read. |
| `commits.skip.messagePatterns` and `pr.skip.titlePatterns` are PCRE patterns that ignore case. Lookahead, lookbehind and backreferences work as in JavaScript, but JavaScript-only syntax (for example `\cX` escapes or the `v` flag's set notation) may be refused. Some syntax is read differently: `\A`, `\z`, `\h`, `\R`, `\K`, `\Q..\E`, `\p{..}`, `[[:alpha:]]` and `{,3}` have a meaning of their own, `\w` and `\b` know letters beyond ASCII, and `$` also matches before a final line end. | Blood has no JavaScript regular expressions; the PCRE dialect is the closest. |
| `commits.skip.authors` is compared without regard to case, as `pr.skip` labels and authors are. 0.17 compared commit authors exactly. | The configuration guide promises case-insensitive authors for both skip rules, and Git author names vary in case. |
| A breaking note cut at 240 characters is never cut inside a character. | 0.17 could leave half of an emoji in the note. |
| A breaking commit or pull request gives a package below 1.0.0 a minor bump instead of a major one by default, with a warning on stderr for each lowered package; `commits.breakingBelowOne: "major"` restores 0.17's bump. Explicit bumps and stones are never lowered. | Semantic Versioning gives 0.x no promise of stability, and agents write breaking commits that would otherwise release 1.0.0 without a person deciding it. |
| When the id in a malformed stone file is a list or an object, the message shows it as JSON. | Blood has no JavaScript `String()`. |
| A new stone is numbered one more than the highest number among the pending stones rather than one more than their count; ids that start with no number, or with one above 1,000,000,000, are ignored. | Deleting a stone no longer lets the next one reuse its number, which could place it before an older stone in listings and changelogs. |

## Release

| Difference | Reason |
| --- | --- |
| The id of a release in the ledger never equals the one 0.17 gives the same release. A release is refused as done when any readable ledger in the history records the same base commit, options, packages and stones. | The id of 0.17 depended on the order in which its code listed the options; comparing the content keeps the guard for releases that either version completed. |
| A Git failure while the release source is hashed or checked has the `_tag` `GitFailed` and names the command and Git's message. A failed `npm pack` or `npm view` names the command, its exit code and directory, with npm's stderr as a cause. | 0.17 passed on a general shell error. |
| The npm dist-tag also follows the members of a release unit whose launcher is private, and a prerelease channel cannot be called `latest`. A release that an earlier version began keeps the tag it recorded when `roll --resume` finishes it. | 0.17 gave such a prerelease the tag `latest`, which every `npm install` without a version takes. |
| With `release.npm` on, `roll --pr` refuses a release that has no single npm dist-tag. | 0.17 opened the pull request. `roll --publish-only` then refused a mix of dist-tags, once its versions were on the base branch, and published a channel called `latest`. |
| A checkout that cannot be restored after `roll --pr` carries Git's message in `causes`, and a failure whose recovery also fails reports both as `causes` under `_tag` `AggregateError`. | The causes of 0.17 did not say what Git had answered. |
| `roll --pr` cuts the release from the base branch as it is on `origin`, also in a clone that tracks only another branch, such as one made with `git clone --single-branch --branch <other>`. | 0.17 could not check the base out there, or cut the release from an older commit of it without a word. |
| When a run fails and its run lock cannot be given back either, that warning is one of the failure's `causes`. | 0.17 logged it as a line of its own, which JSON output did not hold. |
| A publish manifest whose dependency section is not an object, or whose specifier is not a string, fails with `_tag` `TypeError` naming the section, the dependency and the package. | 0.17 failed there only by accident, or published an object made from the characters of a string. |
| The checks for `release.npmVisibilityTimeout` ask for one package after another instead of all at once. Each may take at least five seconds, so several registries that do not answer can overrun the timeout by that much per package. | Each package keeps a time limit of its own. Only registries that do not answer make a round longer. |
| A release that 0.17 began cannot be resumed when its push remote has a host name with some rare international characters; it is refused as having a changed push remote. | Blood's URL parser leaves the mapping of such names to the program. The release is refused, never pushed elsewhere. |
| `roll --pr` finds the open release pull request from `sisyphus/release` in this repository whether or not it carries the `sisyphus-release` label, skips pull requests from forks, and puts the label back when it updates an existing one; when several match it prefers the one with the label, then the one based on the base branch. If the label cannot be added after the update, the run logs a warning instead of failing. | 0.17 searched by label too, so a removed or failed label made the next run try to create a second pull request. |
| Lock files whose `pid` or `schemaVersion` is written as a fraction or with an exponent (`2.0`, `1e3`) are malformed. | Both versions write plain integers; only a file edited by hand differs. |
| A package's `publishConfig["<scope>:registry"]` is read before npm's configured scope registry and `publishConfig.registry`. | npm lays every key of `publishConfig` over its configuration when it publishes, so the scope registry in the manifest names the package's registry; without it a private package can land on the public registry. |
| In an npm workspace the registries of npm's settings are read at the root of the workspace. | `npm config get` refuses to run in a member of a workspace. 0.17 took that for a missing setting, so a scope registry in `.npmrc` was passed over. |

## Release units

| Difference | Reason |
| --- | --- |
| The version file patterns of `units.<id>.versionFiles` are PCRE patterns in multi-line mode, where 0.17 used JavaScript with the `m` flag. Anchors, `\s`, classes, groups and quantifiers behave the same. | Blood has no JavaScript regular expressions. |
| Units are read in the order of the config file, also when their ids look like numbers. | JavaScript lists such keys first. |
| A tarball of the prebuilt command whose manifest is not JSON fails with `_tag` `SyntaxError` and `Packed manifest of <file> is not valid JSON`, and one whose manifest is `null` with `ReleaseUnitTarballMismatch`. | Both refusals name the tarball, which 0.17 did not. |

## GitHub and GitLab

| Difference | Reason |
| --- | --- |
| GitLab is called through `curl` instead of `fetch`. Without `curl` a GitLab operation fails with `curl is not installed` before anything is pushed or published. Certificates and proxies come from curl's settings (`CURL_CA_BUNDLE`, the system store, `http_proxy`, `https_proxy`, `ALL_PROXY`, `NO_PROXY`) instead of Bun's and `NODE_EXTRA_CA_CERTS`. | Blood's own TLS is not audited yet, so no request goes through it. A self-managed GitLab behind a private CA or proxy needs curl's settings. |
| The token reaches `curl` on its standard input, never in its arguments, and a `.curlrc` is ignored. A token with a line break inside is refused at the start. | Any process can read the arguments of another one, and a user's `.curlrc` could print the token or send it elsewhere. |
| A GitLab request has 30 seconds to connect and 5 minutes in all; a transport failure reads `GitLab API request failed: <curl's message>`. | 0.17 had no limit, so a server that never answered held the release for ever. |
| A redirect to another origin drops the token, and one to a scheme other than `http` or `https` fails. | `fetch` drops only the `Authorization` header there, so this is stricter than 0.17. |
| `version --from-pr` reads every commit of a GitLab merge request and puts the oldest first. It finds what a fast-forward merge landed when that is the source branch's own commits or their squash. A request that GitLab rebased while merging gives one commit that stands for all, or the commits from before the rebase when the clone has them. A failed request for the commits fails the command. | 0.17 read only the first 20 commits, the newest first, so it did not recognise a rebased request with several commits, and it knew only `merge_commit_sha`, which GitLab leaves empty after a fast-forward. The stone then had no commits, or one that stood for all of them. GitLab's answer for the request does not name the commits that its own rebase landed, and Sisyphus does not search for them. |
| In a shallow clone, `version --from-pr` takes the commit at the cut for missing when a request was merged without a merge commit: the packages come from the provider's list of changed files, and one commit stands for all. | Git lists the whole tree as the files of that commit, so 0.17 could put every package in the stone. |
| A `gh` that cannot be started fails with `gh could not be started: <reason>`, without its arguments, and one that fails without a message ends with `Failed with exit code <n>`. | The arguments can carry a pull request body or release notes; 0.17 printed the whole command line. |
| The GitLab workflow templates that `sis init --ci` writes use the `oven/bun:debian` image and install `git`, `curl`, `ca-certificates` and, in the release job, `nodejs` and `npm` with `apt-get` instead of `apk`. | The jobs of 0.17 could not run, and the generated jobs stay on the Debian image; `curl` carries every GitLab API call. |

## Command line

| Difference | Reason |
| --- | --- |
| Progress, previews and next steps are plain lines, on stdout in text mode and on stderr in JSON mode, instead of framed notes and spinners. Failures are `error:`, `hint:` and `caused by:` lines. At a terminal the help breaks its lines between words. | Plain lines read the same in a terminal, a log and a pipe. |
| Questions look different and are drawn on stderr: the question, its choices with a pointer, one line of key hints, and after the answer a record of both. A long list scrolls within the height of the terminal, and `NO_COLOR` turns the colours off. The choices, their order, the defaults and the conditions are the same. | All the CLIs of this repository ask in the same way, and stdout stays the result of the command. |
| A question needs stderr to be a terminal as well as stdin and stdout. With stderr redirected a command behaves as it does outside a terminal, and Git does not ask for credentials. | Nobody would see the question. |
| A signal at a question restores the terminal and frees the release run lock before the command exits with 128 plus the signal's number. | 0.17 had the same exit codes but left the lock for the next run to recover, and after SIGHUP the terminal in raw mode. |
| `--<flag>=true` and `--<flag>=false` are refused with exit code 2. `--no-<flag>` is there only for the settings of [`init` and `roll`](commands.md#behaviour-shared-by-every-command). | 0.17 read the text after `=` as the value, so `--npm=no` meant true. |
| An unknown option is named in the message only when it is spelled like an option; anything else reads `Unknown option`. | A mistyped value passed as an option is not echoed. |
| `init --default --force` leaves `$schema`, `currentRelease` and `lastStone` in the file and removes everything else, where 0.17 wrote every default and kept the unused key `stones`. The settings and `lastStone` are saved in one write. | The same rule as for a new project, and a run that stops in between leaves no config without its baseline. |
| A workflow file that cannot be written fails with `Failed to write <path>: <reason>`, and a GitLab include that is not UTF-8 with `Failed to read <path>: …`. | 0.17 passed the raw error on, or read the include with replaced characters. |
| `sis completions <bash, zsh or fish>` prints a static completion script for both `sis` and `sisyphus`; 0.17 had none. | Completion does not start the program on every Tab, and the scripts need no bash-completion package. |
| `sis check` exits 1 when `release.errors` is not empty or a pending stone is `invalid`; the document is still written to stdout. Its JSON document always carries `warnings`, a list of texts. | A CI job that runs `sis check` no longer stays green until the release fails, and a document that has `warnings` carries the configuration warnings too. |

## Words and encodings

| Difference | Reason |
| --- | --- |
| The part of a message that comes from the runtime differs: `not valid JSON` instead of JavaScript's `SyntaxError` text, and in some messages the operating system's words (`No such file or directory`) instead of Node's (`ENOENT: no such file or directory, open …`). The path and the operation stay. | Blood's JSON parser reports a position, and its runtime words system errors its own way. |
| Text that is not UTF-8 is read with replacement characters: paths in Git's output, targets of symbolic links, and values of environment variables that are passed on to Git, npm, `gh` and `curl`. | Text is always UTF-8 in Blood. The fingerprint of the files that a release owns still uses Git's bytes. |
| Two keys of one JSON object that are both lone surrogate escapes (`"\ud800"`, `"\ud801"`) count as the same key when Sisyphus rewrites the object. | The same reason; no real manifest or config has such keys. |
