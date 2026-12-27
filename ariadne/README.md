# Ariadne (Blood)

This directory holds Ariadne (`ari`) written in Blood: one native executable with no runtime. It will replace the TypeScript Ariadne in [`packages/ariadne`](../packages/ariadne/README.md), which stays the released `@r5n/ariadne` until the Blood build ships. Use the released `ari` for your tasks; its README describes the commands, the configuration and the files under `.ari/`.

## Status

The port lands one slice at a time. So far it holds the ground that every slice stands on: the package, the recordings of what TypeScript gives, JavaScript's rules for text and regular expressions, the values and the files of ari, what stands in SSH signatures and lists of signers, how a shell command line falls into commands and words, which commands of a repository a person has trusted, and how a person signs what they decide about a task. The executable answers `--version`, `--help` and the commands that its help lists, and refuses everything else.

Both versions must be able to use one repository in turn. Every deliberate difference from the TypeScript Ariadne is listed in [docs/changes-from-ts.md](docs/changes-from-ts.md).

## Build and test

Ariadne needs the Blood toolchain pinned in the repository's `workspace.blood` and clang 16 or later.

```sh
~/.blood/bin/blood pkg fetch        # once per checkout
sh ariadne/scripts/test.sh          # build .build/ari and run every test
sh ariadne/scripts/test.sh -k cli:  # one area
```
