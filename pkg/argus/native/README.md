# The C sources of the syntax engine

Argus parses TypeScript, TSX, GDScript, Godot resources and Blood with tree-sitter's own C runtime and one generated grammar for each. `package.blood` compiles the sources in this directory into the program, so a build needs clang and no network access.

`syntax.c` is Argus's own file: the few calls that `src/domain/syntax/native.blood` makes. `signals.c` is Argus's own too and has nothing to do with syntax: it is the signal handler behind `src/platform/end_signals.blood`. So is `include/wctype.h`, see [below](#white-space-letters-and-digits). Everything else is copied from the origins below, in the layout it has there, and only the files that the build reads. Never edit those files: change a patch or a version and generate them again. `tables/` and `packed/` are Argus's own too, see [below](#packed-tables).

| Directory | Origin | Licence |
| --- | --- | --- |
| `tree-sitter/` | [tree-sitter](https://github.com/tree-sitter/tree-sitter/tree/v0.27.3) 0.27.3, `lib/`; `lib/src/unicode/` is from ICU | MIT, ICU |
| `tree-sitter-typescript/` | [tree-sitter-typescript](https://github.com/tree-sitter/tree-sitter-typescript/tree/f975a621f4e7f532fe322e13c4f79495e0a7b2e7) 0.23.2, revision `f975a621f4e7f532fe322e13c4f79495e0a7b2e7`, with `patches/tree-sitter-typescript.patch`, generated on the grammar of npm `tree-sitter-javascript` 0.23.1 | MIT |
| `tree-sitter-gdscript/` | npm [tree-sitter-gdscript](https://www.npmjs.com/package/tree-sitter-gdscript/v/6.1.0) 6.1.0, the sources as published | MIT |
| `musl/` | the table of letters of [musl](https://musl.libc.org) 1.2.5, as [Emscripten](https://github.com/emscripten-core/emscripten/tree/09f52557f0d48b65b8c724853ed8f4e8bf80e669/system/lib/libc/musl) 4.0.15 has it, revision `09f52557f0d48b65b8c724853ed8f4e8bf80e669` | MIT |
| `tree-sitter-godot-resource/` | [tree-sitter-godot-resource](https://github.com/PrestonKnopp/tree-sitter-godot-resource/tree/302c1895f54bf74d53a08572f7b26a6614209adc), revision `302c1895f54bf74d53a08572f7b26a6614209adc`, with `patches/tree-sitter-godot-resource.patch` | MIT |
| `tree-sitter-blood/` | [Blood](https://github.com/anomalyco/blood/tree/427981f4d5a53da52eaa1f70b75170bd23c2de46/editors/tree-sitter) 0.0.25, revision `427981f4d5a53da52eaa1f70b75170bd23c2de46`, `editors/tree-sitter/`, with `patches/tree-sitter-blood.patch` | MIT |

The licence texts are in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).

The patch for TypeScript adds `export type * from` and `export type * as name from`, import types as array elements and in indexed types, variance annotations and auto-accessor fields. The one for Godot resources adds trailing commas in arrays and dictionaries, and dots in property paths, and ends a string after an escaped backslash (`"C:\\"`). The one for Blood adds `let assert <pattern> = <value>`.

Take the Blood grammar from `anomalyco/blood` at the tag of a release, not from the mirror `anomalyco/tree-sitter-blood`, which can be older than the syntax in use. What it still refuses in the 6,248 sources of Blood 0.0.25 are eight files: tagged strings such as `sql"…"` where one expression is expected, type arguments that end an expression (`Option.None<f32>`), a pipe closure after a call, `${...}` in the title of a test, and the manifest of a migration. It also reads `if a is .List { items } && items.len() != n() { … }` as an `if` that ends after `{ items }`; the source of the function is whole, but `items` is then no local.

Releases of tree-sitter recover differently from some syntax errors, and argus names the place of the first one. The recordings in `../fixtures/typescript/` come from `web-tree-sitter` 0.27.3, the runtime of the former TypeScript Argus, and `syntax-errors.txt` there pins sources that 0.27.2 reads in another way. So a newer runtime can name other places than the recordings do.

## Sparse tables

A generated parser finds its next step in two tables. In the dense one every state has a place for every symbol; in the sparse one a state lists only the symbols that it accepts. tree-sitter puts each state with more than 64 symbols into the dense table and offers no option for it. The Blood grammar has 369 symbols and 4,137 such states, so 3 MB of its 3.45 MB were mostly zeros, and the release binary has a budget. The TypeScript and TSX grammars have 1,197 and 1,171 such states and take 1 MB less together, which makes room for the Blood grammar.

`sparse-tables.awk` moves the rows of the dense table into the sparse one, all but the first two, which tree-sitter keeps dense itself. The runtime reads both (`ts_language_lookup` in `tree-sitter/lib/src/language.h`), so the steps and the trees stay the same; only a look into the table takes longer. The script writes the same bytes on every run and refuses a table of another form.

`GENERATED` holds the number of dense states that each of these parsers had, so `verify.sh` can put the rows back: every entry is there, and nothing else.

## Packed tables

Most of a parser is six tables, 3.8 MB of numbers in the five grammars. The program holds them packed, 0.4 MB, and unpacks those of a grammar into memory when it first parses a source of that language. `packed/<grammar>.c` is what `package.blood` compiles: it includes the parser with `ARGUS_PACKED_TABLES`, under which each large table is an empty array, and it holds the bytes that `tables/unpack.c` puts into them. The bytes are blocks in the layout of LZ4, which needs a decoder of 60 lines and no library; the 32-bit numbers of `ts_small_parse_table_map` are packed as differences.

A parser with [sparse tables](#sparse-tables) is also widened after unpacking: `tables/widen.h` puts the states that tree-sitter had made dense back into a dense table in memory, since the search through a sparse row made parsing Blood about 60 % slower. `GENERATED` says how many states that is.

`tables/guard.awk` adds the empty arrays to each parser, and takes them out again byte for byte. `tables/generate.sh` writes `packed/` with `tables/pack.c`, which includes a parser and packs the bytes that the compiler gives its tables. `verify.sh` runs `tables/check.sh`: it fails unless `packed/` is what `generate.sh` writes, and unless every table that a packed parser unpacks equals, byte for byte, the table of the vendored parser and every step of every state at every symbol is the same after widening.

`GENERATED` lists every parser with the SHA-256 of the file as its origin gives it. `sh pkg/argus/native/verify.sh` takes the guards out, puts the rows of the [sparse tables](#sparse-tables) back and fails unless the result has that SHA-256.

## White space, letters and digits

The scanners of the TypeScript, TSX and Godot resource grammars call `iswspace`, `iswalpha` and `iswdigit`, and tree-sitter's queries `iswspace` and `iswalnum`. The grammars expect the answers of musl, which come from Unicode tables: a WebAssembly build of a grammar has them, and the recordings were made with one. The libc of macOS and glibc know only ASCII unless the program sets a locale that the machine has, so a scanner compiled against them refuses valid sources: a line that ends in U+3000, or an identifier like `iné` on the line after an expression.

`include/wctype.h` gives every platform the answers of musl. `package.blood` names `include/` first in `include_dirs`, and a compiler searches those directories before the system's. The header has only the functions above, so a source that calls another one, such as `towlower`, fails to compile; add it with musl's rule.

The recording `syntax-characters` holds what web-tree-sitter makes of every white space of musl, of its neighbours and of letters from every part of the table. Run `sh scripts/test.sh argus -k syntax:` after a change to `include/`, `include_dirs` or a version below. A runtime built with another Emscripten can bring a newer table: tree-sitter names its version in `crates/loader/emscripten-version`.

## Checksums

`SHA256SUMS` lists every copied file. `sh pkg/argus/native/verify.sh` checks that the directory holds exactly those files, the [sparse tables](#sparse-tables) and the [packed ones](#packed-tables). The downloads that they come from:

| Download | SHA-256 |
| --- | --- |
| tree-sitter `v0.27.3.tar.gz` | `4aa0c32f52ea3088a26e96caded6c663ff8f10069a0e11011f15f320c0e0e0d7` |
| tree-sitter CLI 0.27.0 `tree-sitter-macos-arm64.gz` | `70f7573b2b2e5371a5b58cc5227d2ad981fd5374596b9874e770af486060774e` |
| tree-sitter-typescript `f975a621….tar.gz` | `4de2e82e557810eecb93cb3b31fbb3bd28ba4c91ba9a6c6164bcaa074125b7b5` |
| `tree-sitter-javascript-0.23.1.tgz` | `90e80b25a67517a4daf6ad751557bee21efbda7b7a5a554897933245d1734398` |
| `tree-sitter-gdscript-6.1.0.tgz` | `dc6e293c6821c3790412f4c19ba18edda2ef72eacf0df1e6ba222f17c910f13f` |
| tree-sitter-godot-resource `302c1895….tar.gz` | `ae3d52faab86c400e34d25a55df11b293dfce03a63f5c286df11d03bbd32de0d` |
| Blood `427981f4…/LICENSE` | `b1fe69afe2f6fe0884efc8936dab69bbdf3a319b3828a965ee1304fbd6a60021` |
| Blood `427981f4…/editors/tree-sitter/grammar.js` | `1792cdb1db2dc0afef3741f0bc51abc34cf5a8d346ddc6511780e0123a85e8cd` |
| Blood `427981f4…/editors/tree-sitter/tree-sitter.json` | `5b0a26d9658d6caae8764d983de1e23ee4a436672822b48b82a472a742af643b` |
| Blood `427981f4…/editors/tree-sitter/src/scanner.c` | `ae50c9e04f2b242f8e51e84c4a003c520b2a2bb9ff4fcb2e7985e4c2c0c3001f` |
| Emscripten `09f52557…/system/lib/libc/musl/src/ctype/alpha.h` | `bf14a0a8e2e3722e8d618d00f903be102a0214c4ab30d96dc8d7f3e15c5106e7` |

## Generating the sources again

On macOS arm64, with curl, tar, patch and Node.js 22 or later:

```sh
sh pkg/argus/native/regenerate.sh <empty directory>
```

It makes the downloads above, checks each against its SHA-256, applies the patches, runs `tree-sitter generate --abi 15 --js-runtime node` with CLI 0.27.0 in `typescript/`, `tsx/` and the grammars of Godot resources and Blood, makes the [tables sparse](#sparse-tables), adds the guards of the [packed tables](#packed-tables), and fails unless the result is byte for byte what is here. No install script of a package runs.

To move a version: change it and its SHA-256 in the script and in this file, run the script with `--write`, which replaces the files, `SHA256SUMS`, `GENERATED` and `packed/`, then run the syntax tests. The recordings hold what web-tree-sitter gave, and nothing can record them again: a difference needs a reason, and [the guide for contributors](../AGENTS.md#recordings) says where it goes. A runtime that needs another file fails to compile; `clang -M` names it, and a line for it in `SHA256SUMS` makes `--write` copy it.
