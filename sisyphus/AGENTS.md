# Sisyphus (Blood) - Agent Guidelines

Sisyphus rewritten in Blood: one package, namespace `sisyphus`, built to one native executable. The root [AGENTS.md](../AGENTS.md) still applies; this guide covers what differs from the TypeScript packages. The TypeScript sisyphus in `packages/sisyphus` keeps releasing the repository until this one is proven: never change it from a Blood task. Every deliberate difference from it is listed in [docs/changes-from-ts.md](docs/changes-from-ts.md).

## Toolchain

| Task | Command |
|------|---------|
| Fetch the dependencies, once per checkout | `~/.blood/bin/blood pkg fetch` |
| Type check | `~/.blood/bin/blood check` |
| Lint (must report no findings in Sisyphus's own files) | `~/.blood/bin/blood lint $(find src -type f -name '*.blood')` |
| Build the binary | `~/.blood/bin/blood build -o .build/sisyphus` |
| Run every test | `sh scripts/test.sh` |
| Run one area | `sh scripts/test.sh -k config:` |
| Syntax and std reference | `blood guide`, `blood guide std`, `blood guide list` |

- `package.blood` pins `toolchain: "0.0.20"`. Install exactly that release, and move the pin, this guide and the archive digests in `tools/github/blood/install.sh` together; after moving it, `blood pkg update --offline` moves the `regex` lock to the matching tag.
- `ffi: Ffi {}` wires std's own extern services. Sisyphus declares no C symbols of its own.
- The one dependency is `pkg/regex` (`Dep { name: "regex", source: .Blood }`), pinned by `package.lock`; its PCRE engine serves the user's `commits.skip.messagePatterns` and the version patterns of `units.<id>.versionFiles`. Plain `blood lint` also prints the package's own advice; lint the files under `src/` to see Sisyphus's findings alone. `blood lint *.blood` in this directory now names only `package.blood` and reports nothing, which is why the checks of the tasks before the move still pass; new checks lint `src/`.
- `scripts/test.sh` builds `.build/sisyphus` and runs `blood test` with `SIS_BIN` naming it, passing its arguments on; set `BLOOD` to use another compiler path. It sets `BLOOD_TEST_TIMEOUT_MS` to five minutes unless it is set already, because the git and bun subprocesses of a test can wait far longer than the 30-second default on a loaded machine; tests with their own `@timeout` keep it. Always run tests through the script. `blood test` exits 2 when `-k` matches nothing.
- `.blood/` (compiler cache) and `.build/` are ignored. `tsconfig`, `bun check` and Biome do not read this directory.

## Layout

Sources live under `src/`, in the folders of the repository's Blood layout standard (`docs/blood-layout.md`): `cli/` (the command line, help, routing, failures and output), `commands/` (one file or folder per command), `domain/` (pure logic), `services/` (git, npm, providers, the ledger and the release steps, each in its folder), `platform/` (the process lock) and `testing/` (shared harnesses). Every `foo_tests.blood` sits beside `foo.blood`; one package and one namespace, `sisyphus`, so files call each other's `priv` functions across folders. Paths below are relative to `src/`. The standard's shared `clikit` package and the root `workspace.blood` do not exist yet, so the toolchain pin stays in `package.blood`; `cli/fault.blood`, `cli/out.blood`, `cli/vt_strip.blood` and `testing/cli_harness_tests.blood` are what moves into `clikit` once it lands.

| File | Holds |
|------|-------|
| `main.blood`, `version.blood` | the entry point and the name and version |
| `cli/shell.blood` | `exec`: retired paths, help and version, the `help` command, parsing, dispatch and failure output (`cli-core`'s route) |
| `cli/tokens.blood` | the pre-scan of global flags, the command word and leading words (`parseGlobalArgs`, `leadingWords`), options without a value (`prepareFlagValues`), and `Did you mean` matches (`closeMatches`) |
| `cli/spec.blood`, `cli/doc.blood`, `cli/help.blood` | the derived command line, the metadata table and `--help --json` generated from the `std.cli` spec, and the text help pages |
| `cli/repo_state.blood`, `cli/suggest.blood` | the repository state and the help suggestions (`repository-state.ts`, `suggest.ts`) |
| `commands/check.blood`, `commands/stone_mode.blood`, `commands/stone.blood` | `sis check` and `sis stone` (`check.ts`, `stone/*.ts`) |
| `commands/version/input.blood`, `commands/version/command.blood`, `commands/version/pull_request.blood` | `sis version`: its flag checks, manual and commit stones, and `--from-pr` with the pull request analysis (`version*.ts`, `PullRequestAnalyzer.ts`) |
| `commands/init.blood`, `commands/init_ci.blood` | `sis init`: the config from setting flags, the reset, the release baseline; `init --ci`: the workflow selection, provider, overwrite rules and next steps (`init.ts`, `init-ci.ts`) |
| `domain/ci_workflow.blood`, `domain/ci_github.blood`, `domain/ci_gitlab.blood` | the generated CI workflows: their kinds, paths and rendering, and the four templates as raw strings (`ci/CiGenerator.ts`, `ci/templates/`) |
| `cli/fault.blood`, `cli/out.blood`, `cli/vt_strip.blood` | `Fault` (`tag`, `message`, `hint`, `code`, `causes`) and how failures and results are written in text and JSON mode; `strip_vt` is Node's `stripVTControlCharacters` for the JSON failure fields |
| `domain/json.blood`, `domain/text.blood` | `std.json.Value` helpers (members, `with_path`, `deep_merge`), `JSON.stringify` (`js_text`, `js_stringify`, `js_number_text`, `js_members`) and JavaScript white space |
| `domain/json_update.blood` | `update_json`: a JSON text changed to a new value with its layout kept (cli-core's `updateJson`), and the only JSON tokenizer; the config save, the version writer and the member pins go through it |
| `services/config.blood` | `.sisyphus/config.json`: the default document, validation into `Config`, loading, the locked, layout-preserving save and the reset |
| `services/glob.blood`, `services/scan.blood` | Bun-style globs and the workspace scan with its release units (`Package`, `Workspace`, `add_units`) |
| `domain/semver.blood`, `domain/bump.blood` | strict versions and precedence; bumps, prerelease channels, snapshots, labels and `apply_stone` (`Bumped`) |
| `domain/stone.blood`, `services/stones.blood` | the `Stone` record, its validation, file format and merging; stone files, archives and the commits pending stones cover |
| `services/git/git.blood` | the `Child` service (the environment of subprocesses), `child_env_with` (that environment with one variable set), `child_command` (programs found on the child `PATH`), `command_run`, `git_run` and `git_out` |
| `domain/commit.blood`, `services/commits.blood` | conventional commits, breaking footers and notes; reading `git log` and the commit analysis (`CommitGroup`) |
| `services/remote/host.blood`, `services/changelog.blood` | remote and pull request URLs and commit links; changelog entries, their files and rollback |
| `domain/graph.blood`, `domain/plan.blood` | dependents (`collect_dependents`), range rules, publish order with cycle breaking and ignore rules; stripping ignored packages, explaining an empty release, predicting versions and stone data from commit groups |
| `services/writer.blood` | writing the version and member pins into `package.json` through `update_json`, and the rollback |
| `domain/unit.blood`, `services/config_units.blood`, `services/unit_version.blood` | release units: the unit records, `release_members`; the `units` config with the `config.ts` checks; lockstep reading, refusal and writing of member versions, pins and version files (`ReleaseUnit.ts`, `config.ts`, `release-unit-version.ts`) |
| `platform/process_lock.blood`, `services/release/run_lock.blood` | process identities and liveness, the file lock with stale-owner recovery (the TypeScript protocol and files); the release run lock (`begin_release_run`/`end_release_run`) and the push record |
| `services/git/state.blood` | Git state of a release: `HEAD`, refs, owned-path fingerprint and checks, uncommitted sources, rollback refs |
| `services/git/source.blood`, `domain/plan_hash.blood` | the release source hash and checkout validation (`ReleaseSource.ts`); the canonical plan hash (`hashReleasePlan`) |
| `services/release/prepared.blood` | loading a prepared release (`currentRelease`) with its stale-release refusals |
| `domain/summary.blood`, `commands/roll/pr_body.blood` | the release digest, version lists and commit body (`Released`); the release PR title, body and commit message |
| `commands/roll/plan.blood` | roll options from flags over config, the plan of a new release and its preview |
| `services/remote/git.blood` | git commands that reach origin: prompts turned off through `env` overrides (`remote-git.ts`) |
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
| `*_tests.blood` | tests; `testing/harness_tests.blood` holds the shared helpers, `testing/npm_harness_tests.blood` the isolated npm environment, the stand-in `npm` and the fake registry served by `bun`, `testing/push_harness_tests.blood` the bare remotes, the push ledger and the `git` wrapper that observes pushes, `testing/publish_harness_tests.blood` the publishing workspace, the session helpers and the registry that accepts `npm publish` with a placeholder credential in the fixture's own npm user config, `testing/cli_harness_tests.blood` runs the built executable and the TypeScript CLI of the same checkout side by side, `testing/provider_harness_tests.blood` the stand-in `gh`, `glab` and `curl`, the fake GitLab API served by `bun` and an ssh stand-in that routes `git@<host>:acme/tools.git` to a local bare remote, `testing/unit_harness_tests.blood` the release unit of the two-CLI release tests with a prebuilt command that can misbehave |

Keep every file under 1000 lines. A file may not be called `package.blood` or `workspace.blood`: Blood reads those names as manifests. Functions are `priv` unless another package needs them; sibling files in the namespace still see them (a `priv` companion such as `fn Type.method` is visible only in its own file, so shared helpers are free functions).

## Failures and output

Commands fail with a `Fault` carrying a specific `_tag`; only the entry point turns it into output and an exit code. Keep the TypeScript `_tag`s, messages and hints wherever a workflow or a test of `packages/sisyphus` pins them, and list any change in `docs/changes-from-ts.md`. Messages never include a secret.

## Tests

- Name every test with its area prefix, because the ari checks select areas with `-k`: `config:`, `workspace:`, `versions:`, `stones:`, `commits:`, `changelog:`, `graph:`, `writer:`, `lock:`, `gitstate:`, `source:`, `prepared:`, `summary:`, `rollplan:`, `remotegit:`, `rollpr:`, `carry:`, `ledger:`, `npm:`, `push:`, `publish:`, `resume:`, `provider:`, `units:`, `cli:`.
- Test in process with substituted services: `std.sys.MemFs` for files (paths under `/work/repo`), `std.sys.Env.Fixed`, `FixedWall(TEST_WALL_NS)` for the clock, `std.sys.Random.Fixed`. Use `std.r#test.TempDir` with `provide { std.sys.Host }` for anything that needs real files, locks, Git or npm, and run git under `provide { Child.Fixed(git_test_env()) }` so it sees no global or system config and no network remote; `init_repo` and `write_workspace` build fixtures. `std.sys.Host` already provides a clock and random source, so do not provide `FixedWall` or `Random.Fixed` beside it.
- Git and npm run as real subprocesses in temporary directories; tests never touch the network, real npm registries or the user's configuration.
- Port the spec from `packages/sisyphus/tests`: each Blood test names the behaviour the TypeScript test pinned. Pin every bug fix with a test that fails without it.

## Blood notes

- Slices of a `str` are views: `.clone()` one that is kept, returned or stored, and bind a slice to `let x: str = s[a..].clone()` before passing it on when the checker reports `view_escapes`.
- `str.trim()` trims ASCII only; use `js_trim` where the TypeScript code used `trim()`. Lower-case with `s.lower()`.
- Closures cannot be stored in locals; `catch` arms destructure the error. A closure passed to `std.sys.Fs.with_lock` cannot propagate the caller's own failure: return `try f()` from it and propagate the `Result` afterwards.
- `std.cli.Spec` is public: `--help --json` can be generated from the spec (help, value names, defaults and short and long forms are readable). Matching on its private `ArgForm` enum is the fragile part. A plain `str` positional is required; `std.os.args_bytes`, `cli.matches_bytes` and `cli.RawOperand` give lossless argv; `-V` is reserved only when a version is set, and a program can declare its own.
- `std.cli` takes the word after an option as its value even when that word is another option, accepts an empty value, and keeps the `=` of `-m=text`. `cli/tokens.blood` refuses or rewrites these before parsing, as cli-core does (`option_without_value`, `long_inline_values`).
- The templates in `domain/ci_github.blood` and `domain/ci_gitlab.blood` are copies of `packages/sisyphus/src/ci/templates`, and a `cli:` test keeps them equal: change both together. The tests that run the scripts inside the templates (`packages/sisyphus/tests/ci`) are not ported; port them before the TypeScript package is removed.
- `std.os.args()` holds the arguments without the program name. A flag of the root struct is accepted after the subcommand too, so `cli/shell.blood` refuses a decoded `--version` or `--interactive` there itself, as cli-core treats them as root-only; `cli/tokens.blood` reads the global flags before parsing, as cli-core does, so help, version and the JSON mode of a refused line never depend on std.cli. The `cli:` route and help tests compare documents with the TypeScript CLI, so a std.cli change in help or parsing shows up there.
- A child process that inherits the environment (`env = .None` on `std.sys.Command`) gets non-UTF-8 values rewritten to U+FFFD. Pass `std.sys.Env.snapshot()` explicitly when the exact bytes matter.
- The file lock in `platform/process_lock.blood` is the TypeScript lock (same files, sidecars, metadata and process identities), so either version refuses while the other holds it. Change it only together with the TypeScript `release-ledger/write-lock.ts`. The `lock:` interoperability tests run that module with `bun` and find it through `SIS_BIN`, which `scripts/test.sh` sets.
- Start every subprocess with `child_command`: Blood resolves a bare program name through the parent's `PATH`, so a test shim on the `Child` `PATH` is found only through it.
- `str.push_byte` traps on a byte past 127; copy non-ASCII text by slices (`out.push(s[from..i])`), as `js_json_string` does.
- Provider calls go through the `Forge` service: tests provide `Forge.Recorded(log, base, existing)` and read the calls from `log` (`<log>.title` and `<log>.body` hold the text sent); never call a real host.
- A git command that reaches origin runs through `run_remote_git`, which prefixes `env` with the prompt overrides instead of rebuilding the environment, so inherited bytes reach git unchanged.
- The release source and plan hashes must equal the TypeScript ones byte for byte, so either version publishes a release the other prepared; the `source:` and `summary:` tests compare them through `bun`. Sort what JavaScript sorts with `<` or `sort()` by `utf16_before`.
- Read `OwnProcess` once per run with `own_process()` and pass it to every lock. Never take the run lock twice in one process: the holder's own pid counts as a live owner.
- Network calls go through `gh`, `glab` or `curl` as subprocesses, never Blood's TLS, which is unaudited.
