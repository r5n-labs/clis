# Argus (Blood)

This directory holds Argus written in Blood: one native executable with no runtime. It will replace the TypeScript Argus in [`packages/argus`](../packages/argus/README.md), which stays the released `@r5n/argus` until the Blood build ships. Use the released Argus for reviews; its README describes the commands, the configuration and the review state.

## Status

The port lands one slice at a time. So far it holds:

- the configuration: discovery, loading, validation, presets, models and edits;
- the review state: fingerprints, state files, the evaluation cache and its journals, the `run.lock` protocol and run reports;
- the syntax engine: tree-sitter with the TypeScript, TSX, GDScript and Godot resource grammars, compiled in from [`native/`](native/README.md);
- the files of a project: glob patterns, the walk, reading and hashing files, and with a base revision the git snapshot, the files of the base commit and the diffs;
- reading verdicts: submissions, the verdict template and saved verdicts;
- the command line with its help and its menu, `argus init` and `argus config`;
- the npm packages, which CI builds and tests and nobody publishes yet.

`argus run` and `argus report` check their arguments and then say that they are not part of the Blood Argus yet.

Both versions read and write the same `.argus/` files, and each refuses to run while the other holds the cache lock. Every deliberate difference from the TypeScript Argus is listed in [docs/changes-from-ts.md](docs/changes-from-ts.md).

## Build and test

Argus needs the Blood toolchain pinned in the repository's `workspace.blood` and clang 16 or later.

```sh
~/.blood/bin/blood pkg fetch       # once per checkout
sh argus/scripts/test.sh           # build .build/argus and run every test
sh argus/scripts/test.sh -k state: # one area: config:, state:, syntax:, project:, git: or verification:
```

[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) holds the licences of the code that is compiled in.
