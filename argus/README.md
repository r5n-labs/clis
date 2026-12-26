# Argus (Blood)

This directory holds Argus written in Blood: one native executable with no runtime. It will replace the TypeScript Argus in [`packages/argus`](../packages/argus/README.md), which stays the released `@r5n/argus` until the Blood build ships. Use the released Argus for reviews; its README describes the commands, the configuration and the review state.

## Status

The port lands one slice at a time. So far it holds the configuration (discovery, loading, validation, presets, models and edits) and the review state (fingerprints, state files, the evaluation cache and its journals, the `run.lock` protocol and run reports). The executable answers only `argus --version`; the command line arrives with a later slice.

Both versions read and write the same `.argus/` files, and each refuses to run while the other holds the cache lock. Every deliberate difference from the TypeScript Argus is listed in [docs/changes-from-ts.md](docs/changes-from-ts.md).

## Build and test

Argus needs the Blood toolchain pinned in the repository's `workspace.blood`.

```sh
sh argus/scripts/check.sh          # type check and lint
sh argus/scripts/test.sh           # build .build/argus and run every test
sh argus/scripts/test.sh -k state: # one area: config: or state:
```
