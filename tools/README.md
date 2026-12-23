# Tools

Private build, configuration and publication utilities for the R5N CLI monorepo. This directory is tracked with the rest of the repository and requires no separate clone or submodule initialisation.

CLI packages import `bunPackageBuilder` from `@r5n/tools/builder`. It type-checks the package, bundles its entrypoints, enforces an optional size budget and marks CLI output executable. For `type: "cli"` it owns the shebang (see [Trust model](#trust-model)) and, with `maxStartupMs` or `maxRssMb`, runs the built CLI with `--version` 7 times per round, timing Bun alone before each run, and fails when the fastest run exceeds either budget. On a host where Bun alone starts slower than on the reference runner, the time budget is lengthened in the same proportion, at most twice; it is never shortened. While startup is over its budget it pauses and measures again, up to four more rounds, so short load on the machine does not fail a build. [`AGENTS.md`](AGENTS.md) gives the figures and the reasons.

## Trust model

Built CLIs start with `#!/usr/bin/env -S bun --env-file=/dev/null --no-env-file --config=/dev/null`, so running one inside a repository you do not trust does not execute that repository's code merely by starting Bun:

- `--env-file=/dev/null` and `--no-env-file` stop Bun loading `.env`, `.env.local` and `.env.<NODE_ENV>` from the current directory.
- `--config=/dev/null` replaces the `bunfig.toml` that Bun otherwise reads from the current directory, so its `preload` scripts and other runtime settings never apply. The long `=` form is required: on Bun 1.4.5, `-c=/dev/null` still reads the local file, and `--config /dev/null` makes Bun read the local file and then run `/dev/null` as the script.

The guarantee has limits:

- It holds only when the file is executed directly (an installed bin, or `./dist/cli.js`). `bun dist/cli.js`, `bun --bun src/cli.ts` and the root `bun sis`-style shortcuts ignore the first line and read the local `bunfig.toml` and `.env` files.
- It covers Bun's start-up only. Commands that deliberately run repository code, such as `sis roll` running the declared release build or `atlas run` starting a child process, still execute that code with the caller's privileges.
- `env -S` is not part of POSIX: the shebang targets macOS and Linux with GNU coreutils 8.30 or newer. The cwd `bunfig.toml` test in `builder/index.test.ts` runs on macOS and Linux in CI, and the CI `Linux Launchers` job checks the built launcher lines in Docker.

Run `bun test tools --timeout 30000` and `bun check -p tools` from the repository root to validate the utilities, and `bun run lint:size` to check that no tracked `.ts` or `.tsx` file exceeds 1000 lines.

The setup composite action installs Bun through `oven-sh/setup-bun`, pinned to a commit, rather than by running a script downloaded at job time. It skips the Actions cache (`no-cache`), so a job never restores an executable that an earlier run saved. Its optional `bun-version` input defaults to `latest`; dependency installation preserves the frozen lockfile on retries.

Publication honours `publishConfig.access` from the packed manifest (`public` or `restricted`), defaulting to `public` when omitted. Private workspace packages remain excluded from Sisyphus publication.

Publication goes through each CLI package's `package:dryRun` and `package:publish` scripts. They prepare an immutable tarball from verified source and restore the original manifest even after failures. Run them from a pristine worktree: ignored files outside `node_modules` are rejected because they could influence the build. Prereleases use their version's channel as the npm tag (for example, `beta`, `rc` or `nightly`), unless the packed manifest sets `publishConfig.tag`. Dry runs use npm's offline mode without `--force`, retain tag validation and need no registry credentials; they do not verify registry availability or authorisation.
