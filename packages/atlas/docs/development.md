# Development

[Atlas](../README.md) / Development

## Run from source

Clone the monorepo and install its dependencies:

```sh
git clone https://github.com/r5n-labs/clis.git
cd clis
bun install
bun --filter @r5n/atlas dev --help
```

Use `bun --filter @r5n/atlas dev` in place of the installed `atlas` binary when developing in this checkout. Its `dev` script passes `--no-env-file`, as the published binary does, so a `.env` in the checkout does not leak into Atlas. The root `bun atlas` shortcut passes it too; run `bun --no-env-file packages/atlas/src/cli.ts` when you need the same behaviour from another directory.

## Build and check

Run from the monorepo root:

```sh
bun test packages/atlas --timeout 30000
(cd packages/atlas && bun check)
bun --filter @r5n/atlas build
bun packages/atlas/dist/cli.js --help
```

The tests spawn the CLI with `--no-env-file` and never rely on `.env` files. The build bundles runtime dependencies into `dist/cli.js`, whose first line runs Bun with `--env-file=/dev/null --no-env-file`. The executable requires Bun.
