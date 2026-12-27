# Sisyphus (Blood) - Agent Guidelines

Sisyphus, the versioning and release CLI, written in Blood: one package, namespace `sisyphus`, built to one native executable. The root [AGENTS.md](../AGENTS.md) still applies; this guide covers what differs from the TypeScript packages. User-facing behaviour belongs in [README.md](README.md) and [docs/](docs). It replaced a TypeScript package of the same name (up to 0.17): [docs/changes-from-ts.md](docs/changes-from-ts.md) lists every deliberate difference, and the file names in brackets below are those of that version, whose sources are in the history of `packages/sisyphus`.

`bun sis` in this repository runs the published `@r5n/sisyphus` that the root catalog pins, never these sources, so a mistake here cannot break the release that ships it. Run the sources with `.build/sisyphus` after `sh scripts/test.sh` or `blood build`. After a release, move the pin when the repository needs what is new.

## Toolchain

| Task | Command |
|------|---------|
| Fetch the dependencies, once per checkout | `~/.blood/bin/blood pkg fetch` |
| Type check every Blood member | `~/.blood/bin/blood check` |
| Lint every member (must report no findings) | `~/.blood/bin/blood lint` |
| Build the binary | `~/.blood/bin/blood build -o .build/sisyphus` |
| Run every test | `sh scripts/test.sh` |
| Run one area | `sh scripts/test.sh -k config:` |
| Syntax and std reference | `blood guide`, `blood guide std`, `blood guide list` |

- Sisyphus is a member of the repository's Blood workspace, beside the shared `clikit` library and atlas ([docs/blood-layout.md](../docs/blood-layout.md)). The root `workspace.blood` pins the toolchain; install exactly that release. After the pin moves, `blood pkg update` here moves the `regex` lock to the matching tag, in the root `package.lock`.
- `ffi: Ffi {}` wires std's own extern services. Sisyphus declares no C symbols of its own.
- It depends on `clikit` by path and on `pkg/regex` (`Dep { name: "regex", source: .Blood }`), pinned by the root `package.lock`; the PCRE engine of `regex` serves the user's `commits.skip.messagePatterns` and the version patterns of `units.<id>.versionFiles`.
- `scripts/test.sh` builds `.build/sisyphus` and runs `blood test sisyphus` with `SIS_BIN` naming it, passing its arguments on (a bare `blood test` covers the whole workspace); set `BLOOD` to use another compiler path. It sets `BLOOD_TEST_TIMEOUT_MS` to five minutes unless it is set already, because the git and bun subprocesses of a test can wait far longer than the 30-second default on a loaded machine; tests with their own `@timeout` keep it. Always run tests through the script. `blood test` exits 2 when `-k` matches nothing.
- `.blood/` (compiler cache) and `.build/` are ignored. `tsconfig`, `bun check` and Biome do not read this directory.

## Layout

Sources live under `src/`, in the folders of the repository's Blood layout standard (`docs/blood-layout.md`): `cli/` (the command line, help, routing, failures and output), `commands/` (one file or folder per command), `domain/` (pure logic), `services/` (git, npm, providers, the ledger and the release steps, each in its folder), `platform/` (the process lock) and `testing/` (shared harnesses). Every `foo_tests.blood` sits beside `foo.blood`; one package and one namespace, `sisyphus`, so files call each other's `priv` functions across folders. Paths below are relative to `src/`.

What every Blood CLI shares comes from `clikit`, always qualified and never copied here: `clikit.Fault` and `clikit.Outcome`, their constructors and writers, the JSON string helpers, `sanitise` and `strip_vt`, the option tables (`Info`, `CommandDoc`, `OptionDoc`, `PositionalDoc`, `Retired`), the retired-path match and failure, the exit-code text, the questions at a terminal (`clikit.Console`, `ask_confirm`, `ask_text`, `ask_select`, `ask_many`) and the test helpers `doc_of` and `assert_spec_described`. What follows cli-core and differs from atlas stays here: the help pages and documents, the scan of the raw words, the wording of refusals and the shape of a JSON failure.

| File | Holds |
|------|-------|
| `main.blood`, `version.blood` | the entry point and the name and version |
| `cli/shell.blood` | `exec`: retired paths, help and version, the `help` command, parsing, dispatch and failure output (`cli-core`'s route) |
| `cli/menu.blood` | the `-i` menu: what it lists, and running the picked commands until the person leaves (cli-core's `menu.ts`) |
| `cli/ask.blood` | what the questions of the commands share: writing the log before a question, a yes-or-no question that starts on no, the result of a no |
| `cli/tokens.blood` | the pre-scan of global flags, the command word and leading words (`parseGlobalArgs`, `leadingWords`), options without a value (`prepareFlagValues`), and `Did you mean` matches (`closeMatches`) |
| `cli/spec.blood`, `cli/info.blood` | the command line as `std.cli` derives its parser from it, without help text; the tables that describe it (`cli_info`), the one place an option is documented. Add an option to both: a `cli:` test fails while they disagree |
| `cli/doc.blood`, `cli/help.blood` | `--help --json` and the text help pages, laid out from the tables as cli-core lays them out |
| `cli/repo_state.blood`, `cli/suggest.blood` | the repository state and the help suggestions (`repository-state.ts`, `suggest.ts`) |
| `commands/check.blood`, `commands/stone/stone.blood`, `commands/stone/mode.blood`, `commands/stone/picker.blood` | `sis check`, `sis stone`, the choice of its mode from the flags, and the picker a person uses without ids (`check.ts`, `stone/*.ts`) |
| `commands/version/input.blood`, `commands/version/command.blood`, `commands/version/pull_request.blood`, `commands/version/questions.blood` | `sis version`: its flag checks, manual and commit stones, `--from-pr` with the pull request analysis, and the questions for packages, message, description and the final yes (`version*.ts`, `PullRequestAnalyzer.ts`) |
| `commands/init/init.blood`, `commands/init/ci.blood`, `commands/init/questions.blood` | `sis init`: the config from setting flags or from the form, the reset, the release baseline; `init --ci`: the workflow selection, provider, overwrite rules and next steps (`init.ts`, `init-ci.ts`) |
| `domain/ci/workflow.blood`, `domain/ci/github.blood`, `domain/ci/gitlab.blood` | the generated CI workflows: their kinds, paths and rendering, and the four templates as raw strings (`ci/CiGenerator.ts`, `ci/templates/`) |
| `cli/failure.blood` | `report_fault`: a `clikit.Fault` as cli-core writes it, with control characters escaped for the terminal and stripped from the JSON document, which has no `hint` when there is none |
| `domain/json/json.blood`, `domain/text.blood` | `std.json.Value` helpers (members, `with_path`, `deep_merge`), `JSON.stringify` (`js_text`, `js_stringify`, `js_number_text`, `js_members`) and JavaScript white space |
| `domain/json/update.blood` | `update_json`: a JSON text changed to a new value with its layout kept (cli-core's `updateJson`), and the only JSON tokenizer; the config save, the version writer and the member pins go through it |
| `services/config/config.blood` | `.sisyphus/config.json`: the default document, validation into `Config`, loading, the locked, layout-preserving save and the reset |
| `services/glob.blood`, `services/glob_scan.blood`, `services/scan.blood` | globs as `Bun.Glob.match` reads them, the files that `Bun.Glob.scanSync` finds, and the workspace scan with its release units (`Package`, `Workspace`, `add_units`) |
| `domain/semver.blood`, `domain/bump.blood` | strict versions and precedence; bumps, prerelease channels, snapshots, labels and `apply_stone` (`Bumped`) |
| `domain/stone.blood`, `services/stones.blood` | the `Stone` record, its validation, file format and merging; stone files, archives and the commits pending stones cover |
| `services/git/git.blood` | the `Child` service (the environment of subprocesses), `child_env_with` (that environment with one variable set), `child_command` (programs found on the child `PATH`), `command_run`, `git_run` and `git_out` |
| `domain/commit.blood`, `services/commits.blood` | conventional commits, breaking footers and notes; reading `git log` and the commit analysis (`CommitGroup`) |
| `services/remote/host.blood`, `services/changelog.blood` | remote and pull request URLs and commit links; changelog entries, their files and rollback |
| `domain/graph.blood`, `domain/plan/plan.blood` | dependents (`collect_dependents`), range rules, publish order with cycle breaking and ignore rules; stripping ignored packages, explaining an empty release, predicting versions and stone data from commit groups |
| `services/writer.blood` | writing the version and member pins into `package.json` through `update_json`, and the rollback |
| `domain/unit.blood`, `services/config/units.blood`, `services/unit_version.blood` | release units: the unit records, `release_members`; the `units` config with the `config.ts` checks; lockstep reading, refusal and writing of member versions, pins and version files (`ReleaseUnit.ts`, `config.ts`, `release-unit-version.ts`) |
| `platform/process_lock/process_lock.blood`, `services/release/run_lock.blood` | process identities and liveness, the file lock with stale-owner recovery (the TypeScript protocol and files); the release run lock (`begin_release_run`/`end_release_run`) and the push record |
| `services/git/state.blood` | Git state of a release: `HEAD`, refs, owned-path fingerprint and checks, uncommitted sources, rollback refs |
| `services/git/source.blood`, `domain/plan/hash.blood` | the release source hash and checkout validation (`ReleaseSource.ts`); the canonical plan hash (`hashReleasePlan`) |
| `services/release/prepared.blood` | loading a prepared release (`currentRelease`) with its stale-release refusals |
| `domain/summary.blood`, `commands/roll/pr_body.blood` | the release digest, version lists and commit body (`Released`); the release PR title, body and commit message |
| `commands/roll/plan.blood` | roll options from flags over config, the plan of a new release and its preview |
| `services/remote/git.blood` | git commands that reach origin: when git may ask for credentials (`can_ask_credentials`), and prompts turned off through `env` overrides when it may not (`remote-git.ts`) |
| `services/provider/forge.blood` | the `Forge` service (pull requests and labels of the git host), its `Missing` default and the `Recorded` test layer |
| `commands/roll/pr.blood` | `roll --pr`: the release branch, release data, commit and push, the pull request, recovery and the result document |
| `commands/roll/command.blood`, `commands/roll/release.blood` | `sis roll`: mode flags and consent, abort, resume, publish-only and a new release under the run lock, the step sequence with rollback and the incomplete-release error (`roll.ts`, `roll-release.ts`, `roll-publish.ts`, `ReleaseOrchestrator.ts`) |
| `commands/roll/report.blood` | the roll report document: status, packages, operations, tags, blockers and errors (`release-report.ts`, `roll-output.ts`) |
| `services/release/carry.blood` | finding a merged release that can never be published, judging it in a temporary worktree, and carrying its stones (`roll-pr-carry.ts`) |
| `services/ledger/data.blood`, `services/ledger/store.blood`, `services/ledger/handle.blood` | the release ledger document (`LedgerData`, validation with the TypeScript messages, the TypeScript file layout); its storage under the git directory (paths, path-kind and containment checks, artifact integrity, the locked compare-and-swap write, `LedgerConflict`); and the `Ledger` handle (create, load, changes, claim, complete, remove) |
| `services/npm/manifest.blood` | the publish manifest with `catalog:` and `workspace:` specifiers resolved (`tools/scripts/publish-manifest.ts`) |
| `services/npm/registry.blood` | npm dist-tags, the registry of a package, published metadata and publishable packages (`npm-registry.ts`) |
| `services/npm/pack.blood`, `services/npm/build_outputs.blood` | the files `npm pack` ships, staging, tracked and ignored inputs, packed artifacts and their manifest; `release.build` and its declared outputs |
| `services/npm/visibility.blood` | the post-publish registry visibility check (`npm-visibility.ts`) |
| `services/release/local.blood`, `services/git/release_tree.blood` | the release commit with its expected tree, the lightweight tags and the resume checks of a recorded commit (`local-release.ts`, `commit-meta.ts`, `commit-tree.ts`) |
| `services/remote/url.blood`, `services/remote/push.blood` | the canonical push URL through `std.url.parse`, the push remote and destination, the atomic push and the remote refs (`remote-url.ts`) |
| `services/remote/push_reconcile.blood` | the reconciliation of a started push after a crash (`push-reconcile.ts`) |
| `services/release/session.blood`, `services/ledger/plan.blood` | the state of one release run and the durable plan it records in the ledger (`session.ts`, `ledger-plan.ts`) |
| `services/release/preflight.blood` | the checks before a release changes anything (`preflight.ts`) |
| `services/npm/artifacts.blood`, `services/npm/publish.blood` | npm artifact preparation, at-most-once publication with its registry reconciliation, and the push step (`npm-artifacts.ts`, `npm-publish.ts`, `npm-reconcile.ts`, `release-push.ts`) |
| `services/npm/unit_artifacts.blood` | the npm artifacts of a release unit: `SIS_PREBUILT_DIR`, one run of the prebuilt command, and matching its tarballs to the members (`unit-artifacts.ts`) |
| `services/release/local_flow.blood` | the local steps of a release run through its session: versions, changelogs, the release commit, tags, `local-ready` and the push (`ReleaseOrchestrator.ts`) |
| `services/provider/client.blood`, `services/provider/github.blood`, `services/provider/gitlab.blood` | the git provider: detection, creation, pull requests, labels and releases through `gh`, or through `curl` with the GitLab token on its standard input; `Forge.Live` (`providers/*.ts`) |
| `services/provider/release.blood` | provider release notes, the plan in the ledger and at-most-once creation with reconciliation (`release-notes.ts`, `provider-release.ts`) |
| `services/release/rollback.blood`, `services/release/resume.blood`, `services/release/abort.blood` | rolling a local release back, resuming an incomplete release and aborting one that reached nothing external, under the release run lock (`rollback.ts`, `resume.ts`, `abort.ts`) |
| `services/release/unit_regroup.blood` | regrouping the recorded members of a release unit on resume, with the `ReleaseUnitChanged` refusal (`unit-regroup.ts`) |
| `*_tests.blood` | tests; `testing/harness_tests.blood` holds the shared helpers, `testing/npm_harness_tests.blood` the isolated npm environment, the stand-in `npm` and the fake registry served by `bun`, `testing/push_harness_tests.blood` the bare remotes, the push ledger and the `git` wrapper that observes pushes, `testing/publish_harness_tests.blood` the publishing workspace, the session helpers and the registry that accepts `npm publish` with a placeholder credential in the fixture's own npm user config, `testing/cli_harness_tests.blood` runs the built executable, `testing/recording_tests.blood` compares it with the recorded TypeScript results and normalises both, `testing/release_tree_tests.blood` compares release commits and prepared releases with recorded ones, `testing/terminal_harness_tests.blood` runs it on a pseudo-terminal through `clikit.run_on_terminal`, `testing/provider_harness_tests.blood` the stand-in `gh`, `glab` and `curl`, the fake GitLab API served by `bun` and an ssh stand-in that routes `git@<host>:acme/tools.git` to a local bare remote, `testing/unit_harness_tests.blood` the release unit of the two-CLI release tests with a prebuilt command that can misbehave |

Keep every file under 1000 lines. A file may not be called `package.blood` or `workspace.blood`: Blood reads those names as manifests. Functions are `priv` unless another package needs them; sibling files in the namespace still see them (a `priv` companion such as `fn Type.method` is visible only in its own file, so shared helpers are free functions).

## Release path

A roll makes a verified release commit and tags, a root and per-package build with declared outputs, immutable `npm pack` artifacts in a staging directory, an atomic push, `npm publish --ignore-scripts` and an optional provider release.

- Every irreversible step is recorded in the ledger under `.git/sisyphus/release/`, so `roll --resume` and `--abort` can reconcile. Record a step before it starts, never after.
- A release, a publish-only release, `--resume` and `--abort` take the run lock (`begin_release_run`, `.git/sisyphus/release-run.lock`) before they read the stones or the ledger; a second run fails with `ReleaseInProgress`. Abort and rollback `claim` the ledger under its `updatedAt` compare-and-swap before they discard the commit or tags. The push records its child at `release-run.lock.push`, and the lock refuses while a recorded push is alive, so the orphaned push of a killed roll cannot land after `--abort` discarded the release. A lock that cannot be given back is a warning, never a second error.
- `--abort` discards the release commit (`git reset --keep`) and its tags only while nothing external has happened. A push that the remote rejected before any ref landed is recorded as not applied (`ReleasePushNotApplied`), so it can be resumed or aborted.
- `run_preflight` runs every read-only check before the first file changes. `roll --dry-run` runs the same checks through `inspect_preflight` and reports `status: "blocked"` with exit code 1 when one fails.
- `load_prepared_release` is the one definition of a publishable `currentRelease`. Publish-only uses it before it publishes, and the carry of `roll --pr` uses it at the commit that merged the release, so the two can never disagree. Keep the formats of `hash_release_source` and `hash_release_plan` stable: a change makes a sound release that waits for approval look stale. The carry judges that commit only in a temporary worktree, never in the user's checkout.
- All network Git goes through `run_remote_git` or `run_observed_remote_git`. When the run cannot prompt they turn the prompts of Git, its credential manager and SSH off.
- A release unit is one package in every plan, named after its launcher; `release_members` expands it into its members wherever tags, registries, artifacts and the ledger need one entry per npm package. The ledger marks every other member with `releasedBy`, so only the launcher gets a provider release.
- The npm modules read the output of npm 11 and npm 12: `npm pack --json` (an array, or an object keyed by name) and `npm view <name@version> --json` (an object, or an array with one).

## Failures and output

Commands fail with a `clikit.Fault` carrying a specific `_tag`; only the entry point turns it into output and an exit code. Users and workflows rely on the `_tag`s, messages and hints: change one only on purpose, and list a difference from the TypeScript version in `docs/changes-from-ts.md`. Messages never include a secret.

## Tests

- Name every test with its area prefix, because the ari checks select areas with `-k`: `config:`, `workspace:`, `glob:`, `versions:`, `stones:`, `commits:`, `changelog:`, `graph:`, `writer:`, `lock:`, `gitstate:`, `source:`, `prepared:`, `summary:`, `rollplan:`, `remotegit:`, `rollpr:`, `carry:`, `ledger:`, `npm:`, `push:`, `publish:`, `resume:`, `provider:`, `units:`, `cli:`, `ci:` for the scripts in the generated workflows, and `terminal:` for every test on a pseudo-terminal.
- Test in process with substituted services: `std.sys.MemFs` for files (paths under `/work/repo`), `std.sys.Env.Fixed`, `FixedWall(TEST_WALL_NS)` for the clock, `std.sys.Random.Fixed`. Use `std.r#test.TempDir` with `provide { std.sys.Host }` for anything that needs real files, locks, Git or npm, and run git under `provide { Child.Fixed(git_test_env()) }` so it sees no global or system config and no network remote; `init_repo` and `write_workspace` build fixtures. `std.sys.Host` already provides a clock and random source, so do not provide `FixedWall` or `Random.Fixed` beside it.
- Git and npm run as real subprocesses in temporary directories; tests never touch the network, real npm registries or the user's configuration.
- Cover each question in a `terminal:` test: `at_terminal(root, args, [typed("? Create this stone?", ENTER)])` types the keys once the text is on the screen. Include the cancel, and assert that it exits 0 and changes nothing.
- Pin every bug fix with a test that fails without it.
- Nothing describes what `Bun.Glob` does at the edges, and `scanSync` reads a pattern differently from `match`, so after a change to a glob compare with both: `SIS_GLOB_ROUNDS=40 sh sisyphus/scripts/record.sh <checkout> -k "glob: while recording" --show-output --release` takes half a minute and says how many random pairs and workspace lists differ.
- A `ci:` test reads the workflow files that `sis init --ci all` writes, through `generated_files`, and runs the scripts in their steps with `bash`, against stand-ins for `gh` and, on GitLab, `sis`. Test the written file, not the template constant.

### Recordings

The tests need no TypeScript code. What the TypeScript sisyphus gives for the same input is recorded in `fixtures/typescript/<name>.txt`, one file per test, as entries of a title line (`=== sis check --json`) and a text. A test opens its file with `recording(name)`, compares each step with `assert_recorded`, `step` or `settle`, and ends with `close_recording`, which fails when an entry was not used.

- **Record** with `sh sisyphus/scripts/record.sh <checkout> [-k '<area>:']`, where `<checkout>` is a checkout of a commit that still has the TypeScript `packages/sisyphus`, such as the tag `@r5n/sisyphus@0.17.1`, with its dependencies installed. The tests then run the TypeScript code (`scripts/reference.ts` calls the modules that have no command) beside the Blood binary, fail when they disagree, and write only what TypeScript gave. Read the diff of `fixtures/typescript` before you commit it.
- Never edit a recording by hand, and never write into one what the Blood binary printed: the test would then compare Blood with itself. When Blood is meant to differ, leave that part out of the comparison, assert the new behaviour in the test and add a row to `docs/changes-from-ts.md`.
- `normalised` in `testing/recording_tests.blood` is the one place that replaces what changes between runs: the temporary directory, versions, times, ports, process and owner ids, tarball integrities, the output of git and npm, and hashes, which it numbers so that different ones stay different. A hash that must match byte for byte (the release source, the plan) is recorded as it is, over fixed inputs and a fixed clock.

## Packaging

`npm/` holds the four npm packages, as [atlas](../atlas/AGENTS.md#packaging) has them: `npm/sisyphus` (`@r5n/sisyphus`, whose commands `sis` and `sisyphus` are one POSIX `sh` launcher) and `npm/sisyphus-<platform>` for `darwin-arm64`, `linux-x64` and `linux-arm64`. `scripts/build-release.sh`, `scripts/launcher-test.sh` and `scripts/pack.sh` call the shared scripts in `tools/blood/` with the settings in `release.conf`; the release binary has a budget of 3 MB (3,145,728 bytes).

They are the members of the `sisyphus` release unit in `.sisyphus/config.json`. The `Release` workflow builds the binaries, and [atlas's release guide](../atlas/docs/release.md) covers what both CLIs share: the packages, the binaries and the publication. CI packs them with `--dry-run`, and nobody publishes them by hand.

- The version is in `package.blood`, `src/version.blood` and every manifest under `npm/`. Sisyphus writes it on release; never change it by hand. When another file starts to record it, add the file to `versionFiles` in the same change: `tools/scripts/repository-units.test.ts` fails until you do.
- `README.md` and `schema.json` ship in the launcher package. `packages/sisyphus/schema.json` only refers to the schema here, because the configs that earlier versions wrote name that address on `develop`: never delete it.
- `CHANGELOG.md` is sisyphus's changelog for `@r5n/sisyphus`; the entries up to 0.17 describe the TypeScript package.
- Every commit that touches a file in this directory releases the unit, with the bump that the commit's type gives.

## Blood notes

- Slices of a `str` are views: `.clone()` one that is kept, returned or stored, and bind a slice to `let x: str = s[a..].clone()` before passing it on when the checker reports `view_escapes`.
- `str.trim()` trims ASCII only; use `js_trim` where the TypeScript code used `trim()`. Lower-case with `s.lower()`.
- Closures cannot be stored in locals; `catch` arms destructure the error. A closure passed to `std.sys.Fs.with_lock` cannot propagate the caller's own failure: return `try f()` from it and propagate the `Result` afterwards.
- The fields of `std.cli`'s arguments are private: ask a `cli.Spec` through `find_child`, `find_option`, `find_arg`, `field` and `cli.matches`, and describe an option in `cli/info.blood`. A plain `str` positional is required; `std.os.args_bytes`, `cli.matches_bytes` and `cli.RawOperand` give lossless argv; `-V` is reserved only when a version is set, and a program can declare its own.
- `std.cli` takes the word after an option as its value even when that word is another option, accepts an empty value, and keeps the `=` of `-m=text`. `cli/tokens.blood` refuses or rewrites these before parsing, as cli-core does (`option_without_value`, `long_inline_values`).
- The templates in `domain/ci/github.blood` and `domain/ci/gitlab.blood` started as copies of the TypeScript templates, and a `cli:` test compares their SHA-256 with the recorded ones. To change a template on purpose, take it out of that comparison and pin the new behaviour in the `ci:` tests, which run the scripts inside the templates.
- `std.os.args()` holds the arguments without the program name. A flag of the root struct is accepted after the subcommand too, so `cli/shell.blood` refuses a decoded `--version` or `--interactive` there itself, as cli-core treats them as root-only; `cli/tokens.blood` reads the global flags before parsing, as cli-core does, so help, version and the JSON mode of a refused line never depend on std.cli. The `cli:` route and help tests compare documents with those of the TypeScript CLI, so a std.cli change in help or parsing shows up there.
- A child process that inherits the environment (`env = .None` on `std.sys.Command`) gets non-UTF-8 values rewritten to U+FFFD. Pass `std.sys.Env.snapshot()` explicitly when the exact bytes matter.
- The file lock in `platform/process_lock/process_lock.blood` is the TypeScript lock (same files, sidecars, metadata and process identities), so either version refuses while the other holds it. Its format must not change while released TypeScript versions are in use (`release-ledger/write-lock.ts`). The `lock:` interoperability tests plant lock files that TypeScript wrote, held and stale, and compare the shape of what Blood writes with them.
- Start every subprocess with `child_command`: Blood resolves a bare program name through the parent's `PATH`, so a test shim on the `Child` `PATH` is found only through it.
- `str.push_byte` traps on a byte past 127; copy non-ASCII text by slices (`out.push(s[from..i])`), as `js_json_string` does.
- Provider calls go through the `Forge` service: tests provide `Forge.Recorded(log, base, existing)` and read the calls from `log` (`<log>.title` and `<log>.body` hold the text sent); never call a real host.
- A git command that reaches origin runs through `run_remote_git`, which prefixes `env` with the prompt overrides instead of rebuilding the environment, so inherited bytes reach git unchanged. The release push runs through `run_observed_remote_git`, which records its PID and keeps it in this process's group while git may ask for credentials.
- The release source and plan hashes must equal the TypeScript ones byte for byte, so either version publishes a release the other prepared; the `source:` and `summary:` tests compare them with recorded hashes over fixed inputs. Sort what JavaScript sorts with `<` or `sort()` by `utf16_before`.
- Read `OwnProcess` once per run with `own_process()` and pass it to every lock. Never take the run lock twice in one process: the holder's own pid counts as a live owner.
- Network calls go through `gh`, `glab` or `curl` as subprocesses, never Blood's TLS, which is unaudited.
