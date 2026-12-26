# The C sources of the syntax engine

Argus parses TypeScript, TSX, GDScript and Godot resources with tree-sitter's
own C runtime and the same grammars that the TypeScript Argus runs as
WebAssembly. `package.blood` compiles the sources in this directory into the
program, so a build needs clang and no network access.

`syntax.c` is Argus's own file: the few calls that `src/domain/syntax/native.blood`
makes. `signals.c` is Argus's own too and has nothing to do with syntax: it is the
signal handler behind `src/platform/end_signals.blood`. Everything else is copied from the origins below, in the layout it has
there, and only the files that the build reads. Never edit those files: change a
patch or a version and generate them again.

| Directory | Origin | Licence |
| --- | --- | --- |
| `tree-sitter/` | [tree-sitter](https://github.com/tree-sitter/tree-sitter/tree/v0.27.2) 0.27.2, `lib/`; `lib/src/unicode/` is from ICU | MIT, ICU |
| `tree-sitter-typescript/` | [tree-sitter-typescript](https://github.com/tree-sitter/tree-sitter-typescript/tree/f975a621f4e7f532fe322e13c4f79495e0a7b2e7) 0.23.2, revision `f975a621f4e7f532fe322e13c4f79495e0a7b2e7`, with `patches/tree-sitter-typescript.patch`, generated on the grammar of npm `tree-sitter-javascript` 0.23.1 | MIT |
| `tree-sitter-gdscript/` | npm [tree-sitter-gdscript](https://www.npmjs.com/package/tree-sitter-gdscript/v/6.1.0) 6.1.0, the sources as published | MIT |
| `tree-sitter-godot-resource/` | [tree-sitter-godot-resource](https://github.com/PrestonKnopp/tree-sitter-godot-resource/tree/302c1895f54bf74d53a08572f7b26a6614209adc), revision `302c1895f54bf74d53a08572f7b26a6614209adc`, with `patches/tree-sitter-godot-resource.patch` | MIT |

The licence texts are in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).

The patches are the ones that the TypeScript Argus builds its WebAssembly
grammars with. The one for TypeScript adds `export type * from` and `export type
* as name from`, import types as array elements and in indexed types, variance
annotations and auto-accessor fields. The one for Godot resources adds trailing
commas in arrays and dictionaries, and dots in property paths.

## Checksums

`SHA256SUMS` lists every copied file. `sh argus/native/verify.sh` checks that the
directory holds exactly those files. The downloads that they come from:

| Download | SHA-256 |
| --- | --- |
| tree-sitter `v0.27.2.tar.gz` | `356528363bf7fbad12a2cfeb5a2678c0118ef886a4d69ad9a379db5fdef0735f` |
| tree-sitter CLI 0.27.0 `tree-sitter-macos-arm64.gz` | `70f7573b2b2e5371a5b58cc5227d2ad981fd5374596b9874e770af486060774e` |
| tree-sitter-typescript `f975a621….tar.gz` | `4de2e82e557810eecb93cb3b31fbb3bd28ba4c91ba9a6c6164bcaa074125b7b5` |
| `tree-sitter-javascript-0.23.1.tgz` | `90e80b25a67517a4daf6ad751557bee21efbda7b7a5a554897933245d1734398` |
| `tree-sitter-gdscript-6.1.0.tgz` | `dc6e293c6821c3790412f4c19ba18edda2ef72eacf0df1e6ba222f17c910f13f` |
| tree-sitter-godot-resource `302c1895….tar.gz` | `ae3d52faab86c400e34d25a55df11b293dfce03a63f5c286df11d03bbd32de0d` |

## Generating the sources again

On macOS arm64, with curl, tar, patch and Bun:

```sh
sh argus/native/regenerate.sh <empty directory>
```

It downloads the archives above, checks each against its SHA-256, applies the
patches, runs `tree-sitter generate --abi 15 --js-runtime bun` with CLI 0.27.0 in
`typescript/`, `tsx/` and the Godot resource grammar, and fails unless the result
is byte for byte what is here. No install script of a package runs.

To move a version: change it and its SHA-256 in the script and in this file, run
the script with `--write`, which replaces the files and `SHA256SUMS`, then record
the syntax tests again (`argus/AGENTS.md`, Recordings), also with a list of real
files. A runtime that needs another file fails to compile; `clang -M` names it,
and a line for it in `SHA256SUMS` makes `--write` copy it.
